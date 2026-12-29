import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import app from './backend/app.js';
import projectModel from './backend/models/project.model.js';
import { isValidId } from './backend/db/store.js';
import { getJwtSecret } from './backend/config/jwt.js';
import { generateResult } from './backend/services/ai.service.js';
import { authUser } from './backend/middleware/auth.middleware.js';
import {
    startProjectRun,
    stopProjectRun,
    handlePreviewRequest,
} from './backend/services/runner.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
    },
});

// Track active socket users per project room: roomId -> Map<socketId, { _id, email }>
const roomPresence = new Map<string, Map<string, { _id: string; email: string }>>();

function emitRoomUsers(roomId: string) {
    const members = roomPresence.get(roomId);
    if (!members) {
        io.to(roomId).emit('room-users', []);
        return;
    }
    const uniqueById = new Map<string, { _id: string; email: string }>();
    for (const user of members.values()) {
        uniqueById.set(user._id, user);
    }
    io.to(roomId).emit('room-users', Array.from(uniqueById.values()));
}

// Enable SharedArrayBuffer for WebContainer without blocking external resources
app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    next();
});

type AuthRequest = express.Request & { user?: { _id: string; email: string } };

// Server-side runner endpoints (fallback when WebContainer isolation is unavailable)
app.post('/projects/:projectId/run', authUser, async (req, res) => {
    const authReq = req as AuthRequest;
    const projectId = String(req.params.projectId || '');
    if (!isValidId(projectId)) {
        return res.status(400).json({ error: 'Invalid projectId' });
    }
    const project = await projectModel.findById(projectId);
    if (!project || !authReq.user || !project.users.includes(authReq.user._id)) {
        return res.status(403).json({ error: 'Unauthorized for this project' });
    }

    const fileTree =
        req.body?.fileTree && typeof req.body.fileTree === 'object'
            ? req.body.fileTree
            : project.fileTree || {};
    const preferredFile = typeof req.body?.preferredFile === 'string' ? req.body.preferredFile : undefined;

    const emit = (event: string, payload: unknown) => {
        if (event === 'output') io.to(projectId).emit('terminal-output', payload);
        if (event === 'status') io.to(projectId).emit('terminal-status', payload);
        if (event === 'preview') io.to(projectId).emit('preview-ready', payload);
    };

    try {
        const result = await startProjectRun({ projectId, fileTree, preferredFile, emit });
        return res.status(200).json(result);
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to start project runner.';
        emit('output', { text: msg, type: 'error' });
        emit('status', 'error');
        return res.status(400).json({ error: msg });
    }
});

app.post('/projects/:projectId/stop', authUser, async (req, res) => {
    const authReq = req as AuthRequest;
    const projectId = String(req.params.projectId || '');
    if (!isValidId(projectId)) {
        return res.status(400).json({ error: 'Invalid projectId' });
    }
    const project = await projectModel.findById(projectId);
    if (!project || !authReq.user || !project.users.includes(authReq.user._id)) {
        return res.status(403).json({ error: 'Unauthorized for this project' });
    }

    const emit = (event: string, payload: unknown) => {
        if (event === 'output') io.to(projectId).emit('terminal-output', payload);
        if (event === 'status') io.to(projectId).emit('terminal-status', payload);
    };
    const stopped = stopProjectRun(projectId, emit);
    return res.status(200).json({ stopped });
});

app.all('/preview/:projectId', handlePreviewRequest);
app.all('/preview/:projectId/*', handlePreviewRequest);

io.use(async (socket, next) => {
    try {
        const authHeader = socket.handshake.headers.authorization;
        const token =
            socket.handshake.auth?.token ||
            (authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null);
        const projectId = socket.handshake.query.projectId;

        if (!isValidId(projectId)) {
            return next(new Error('Invalid projectId'));
        }

        const project = await projectModel.findById(projectId);
        if (!project) {
            return next(new Error('Project not found'));
        }

        if (!token) {
            return next(new Error('Authentication error'));
        }

        const decoded = jwt.verify(token, getJwtSecret()) as { _id?: string; email?: string };
        if (!decoded?.email) {
            return next(new Error('Authentication error'));
        }

        socket.data.project = project;
        socket.data.user = { _id: decoded._id || '', email: decoded.email };
        next();
    } catch (error) {
        next(error instanceof Error ? error : new Error('Authentication error'));
    }
});

io.on('connection', (socket) => {
    const project = socket.data.project;
    const user = socket.data.user;
    const roomId = project._id.toString();

    socket.join(roomId);
    if (!roomPresence.has(roomId)) {
        roomPresence.set(roomId, new Map());
    }
    roomPresence.get(roomId)!.set(socket.id, user);
    emitRoomUsers(roomId);

    socket.on('user-typing', (isTyping: boolean) => {
        socket.broadcast.to(roomId).emit('user-typing', {
            user,
            isTyping: Boolean(isTyping),
        });
    });

    socket.on('file-change', async (payload: { fileTree?: Record<string, unknown> }) => {
        if (!payload?.fileTree || typeof payload.fileTree !== 'object') return;
        await projectModel.findOneAndUpdate({ _id: roomId }, { fileTree: payload.fileTree });
        socket.broadcast.to(roomId).emit('file-change', {
            fileTree: payload.fileTree,
            sender: user,
        });
    });

    socket.on('project-message', async (data) => {
        const message = typeof data?.message === 'string' ? data.message : '';
        if (!message.trim()) return;

        const savedMessage = await projectModel.appendMessage(roomId, {
            message,
            sender: data?.sender || user,
        });

        socket.broadcast.to(roomId).emit('project-message', savedMessage || data);

        if (message.includes('@ai')) {
            const prompt = message.replace('@ai', '').trim();
            io.to(roomId).emit('ai-status', { generating: true });
            try {
                const result = await generateResult(prompt);
                // Persist any AI-generated fileTree directly to the project
                try {
                    const parsed = JSON.parse(result);
                    if (parsed?.fileTree && typeof parsed.fileTree === 'object') {
                        await projectModel.findOneAndUpdate({ _id: roomId }, { fileTree: parsed.fileTree });
                    }
                } catch {
                    // Plain text or non-fileTree response — skip fileTree update
                }

                const aiMessage = await projectModel.appendMessage(roomId, {
                    message: result,
                    sender: {
                        _id: 'ai',
                        email: 'AI',
                    },
                });
                io.to(roomId).emit('project-message', aiMessage);
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Failed to generate AI response.';
                const aiErr = await projectModel.appendMessage(roomId, {
                    message: JSON.stringify({ text: `AI error: ${errorMessage}` }),
                    sender: {
                        _id: 'ai',
                        email: 'AI',
                    },
                });
                io.to(roomId).emit('project-message', aiErr);
            } finally {
                io.to(roomId).emit('ai-status', { generating: false });
            }
        }
    });

    socket.on('disconnect', () => {
        const members = roomPresence.get(roomId);
        if (members) {
            members.delete(socket.id);
            if (members.size === 0) {
                roomPresence.delete(roomId);
            }
        }
        socket.broadcast.to(roomId).emit('user-typing', { user, isTyping: false });
        emitRoomUsers(roomId);
        socket.leave(roomId);
    });
});

async function startServer() {
    if (isProduction) {
        const distDir = path.join(__dirname, 'dist');
        app.use(express.static(distDir));
        app.get('*', (_req, res) => {
            res.sendFile(path.join(distDir, 'index.html'));
        });
    } else {
        const { createServer: createViteServer } = await import('vite');
        const vite = await createViteServer({
            server: {
                middlewareMode: true,
                hmr: process.env.DISABLE_HMR !== 'true',
                watch: process.env.DISABLE_HMR === 'true' ? null : {},
            },
            appType: 'spa',
        });
        app.use(vite.middlewares);
    }

    server.listen(port, '0.0.0.0', () => {
        console.log(`Server is running on http://0.0.0.0:${port}`);
    });
}

startServer();
