import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

const RUN_ROOT = path.join(os.tmpdir(), 'dev-collab-runs');
const MAX_RUNTIME_MS = 5 * 60 * 1000;

// Map<projectId, { mode, proc, port, tempDir, timer, pollTimer }>
const activeRuns = new Map();

const PORT_SHIM_SOURCE = `'use strict';
const net = require('net');
const targetPort = Number(process.env.DEV_COLLAB_PORT || process.env.PORT);
if (targetPort) {
  const originalListen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (...args) {
    if (args.length > 0 && typeof args[0] === 'number') {
      args[0] = targetPort;
    } else if (args.length > 0 && typeof args[0] === 'string' && /^\\d+$/.test(args[0])) {
      args[0] = String(targetPort);
    } else if (args.length > 0 && args[0] && typeof args[0] === 'object' && 'port' in args[0]) {
      args[0] = { ...args[0], port: targetPort };
    }
    return originalListen.apply(this, args);
  };
}
`;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
};

function sanitizeRelativePath(filename) {
    const cleaned = String(filename || '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('\0') || cleaned.split('/').some((part) => part === '..' || part === '.')) {
        return null;
    }
    return cleaned;
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on('error', reject);
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            const port = typeof addr === 'object' && addr ? addr.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

function checkPortOpen(port) {
    return new Promise((resolve) => {
        const sock = net.createConnection({ port, host: '127.0.0.1' });
        sock.setTimeout(300);
        sock.on('connect', () => {
            sock.destroy();
            resolve(true);
        });
        sock.on('error', () => resolve(false));
        sock.on('timeout', () => {
            sock.destroy();
            resolve(false);
        });
    });
}

function writeFilesToTempDir(projectId, fileTree) {
    const tempDir = path.join(RUN_ROOT, projectId);
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.mkdirSync(tempDir, { recursive: true });

    const writtenFiles = [];
    for (const [name, entry] of Object.entries(fileTree || {})) {
        const rel = sanitizeRelativePath(name);
        if (!rel) continue;
        const targetPath = path.join(tempDir, rel);
        if (!targetPath.startsWith(tempDir + path.sep)) continue;
        const contents = typeof entry?.file?.contents === 'string' ? entry.file.contents : '';
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, contents, 'utf-8');
        writtenFiles.push(rel);
    }

    return { tempDir, writtenFiles };
}

function detectEntry(fileTree, preferredFile) {
    const keys = Object.keys(fileTree || {});
    if (keys.length === 0) return { mode: 'empty', entryFile: null };

    let pkg = null;
    if (fileTree['package.json']?.file?.contents) {
        try {
            pkg = JSON.parse(fileTree['package.json'].file.contents);
        } catch {
            pkg = null;
        }
    }

    // Check package.json start script for node entry
    const startScript = typeof pkg?.scripts?.start === 'string' ? pkg.scripts.start.trim() : '';
    const nodeMatch = startScript.match(/^node\s+([^\s]+)/);
    if (nodeMatch && fileTree[nodeMatch[1]]) {
        return { mode: 'node', entryFile: nodeMatch[1] };
    }

    // Check package.json main field
    if (typeof pkg?.main === 'string' && fileTree[pkg.main] && /\.(js|mjs|cjs)$/.test(pkg.main)) {
        return { mode: 'node', entryFile: pkg.main };
    }

    // Prefer static preview if index.html exists and no common Node server entry is declared
    const commonNodeEntries = ['server.js', 'app.js', 'index.js', 'main.js'];
    const foundNodeEntry = commonNodeEntries.find((f) => fileTree[f]);
    if (fileTree['index.html'] && !startScript && !pkg?.dependencies?.express) {
        return { mode: 'static', entryFile: 'index.html' };
    }

    if (foundNodeEntry) {
        return { mode: 'node', entryFile: foundNodeEntry };
    }

    if (preferredFile && fileTree[preferredFile]) {
        if (preferredFile.endsWith('.html')) {
            return { mode: 'static', entryFile: preferredFile };
        }
        if (/\.(js|mjs|cjs)$/.test(preferredFile)) {
            return { mode: 'node', entryFile: preferredFile };
        }
    }

    const firstJs = keys.find((k) => /\.(js|mjs|cjs)$/.test(k));
    if (firstJs) {
        return { mode: 'node', entryFile: firstJs };
    }

    const firstHtml = keys.find((k) => /\.html?$/.test(k));
    if (firstHtml) {
        return { mode: 'static', entryFile: firstHtml };
    }

    return { mode: 'unsupported', entryFile: null };
}

export function stopProjectRun(projectId, emit) {
    const existing = activeRuns.get(projectId);
    if (!existing) return false;

    if (existing.timer) clearTimeout(existing.timer);
    if (existing.pollTimer) clearInterval(existing.pollTimer);
    if (existing.proc && !existing.proc.killed) {
        try {
            existing.proc.kill('SIGTERM');
            setTimeout(() => {
                if (existing.proc && !existing.proc.killed) {
                    existing.proc.kill('SIGKILL');
                }
            }, 1000).unref();
        } catch {
            // ignore kill error
        }
    }

    activeRuns.delete(projectId);
    if (emit) {
        emit('status', 'stopped');
        emit('output', { text: 'Process stopped.', type: 'system' });
    }
    return true;
}

export async function startProjectRun({ projectId, fileTree, preferredFile, emit }) {
    stopProjectRun(projectId);

    const { tempDir, writtenFiles } = writeFilesToTempDir(projectId, fileTree);
    if (writtenFiles.length === 0) {
        throw new Error('No files found in project to run.');
    }

    const { mode, entryFile } = detectEntry(fileTree, preferredFile);

    if (mode === 'static' && entryFile) {
        const previewUrl = `/preview/${projectId}/${entryFile}`;
        activeRuns.set(projectId, { mode: 'static', proc: null, port: null, tempDir, timer: null, pollTimer: null });
        emit('output', { text: `Serving static files from project workspace (${writtenFiles.length} files).`, type: 'system' });
        emit('output', { text: `Preview ready at ${previewUrl}`, type: 'system' });
        emit('status', 'running');
        emit('preview', previewUrl);
        return { mode: 'static', entryFile, previewUrl };
    }

    if (mode !== 'node' || !entryFile) {
        throw new Error('No runnable .js or .html entry file found. Add app.js, index.js, or index.html.');
    }

    const freePort = await getFreePort();
    const shimPath = path.join(tempDir, '__devcollab_port_shim.cjs');
    fs.writeFileSync(shimPath, PORT_SHIM_SOURCE, 'utf-8');

    const rootNodeModules = path.join(process.cwd(), 'node_modules');
    emit('status', 'running');
    emit('output', { text: `> node ${entryFile} (server runner)`, type: 'system' });

    const proc = spawn(process.execPath, ['--require', shimPath, entryFile], {
        cwd: tempDir,
        env: {
            ...process.env,
            PORT: String(freePort),
            DEV_COLLAB_PORT: String(freePort),
            NODE_PATH: rootNodeModules,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
        emit('output', { text: 'Stopped after reaching 5-minute runtime limit.', type: 'system' });
        stopProjectRun(projectId, emit);
    }, MAX_RUNTIME_MS);
    timer.unref();

    let previewAnnounced = false;
    let attempts = 0;
    const pollTimer = setInterval(async () => {
        attempts += 1;
        if (previewAnnounced || attempts > 32) {
            clearInterval(pollTimer);
            return;
        }
        const open = await checkPortOpen(freePort);
        if (open) {
            previewAnnounced = true;
            clearInterval(pollTimer);
            const previewUrl = `/preview/${projectId}/`;
            emit('output', { text: `Server listening — live preview ready at ${previewUrl}`, type: 'system' });
            emit('preview', previewUrl);
        }
    }, 250);
    pollTimer.unref();

    activeRuns.set(projectId, { mode: 'node', proc, port: freePort, tempDir, timer, pollTimer });

    proc.stdout.on('data', (chunk) => {
        emit('output', { text: chunk.toString('utf-8'), type: 'stdout' });
    });

    proc.stderr.on('data', (chunk) => {
        emit('output', { text: chunk.toString('utf-8'), type: 'error' });
    });

    proc.on('error', (err) => {
        clearTimeout(timer);
        clearInterval(pollTimer);
        activeRuns.delete(projectId);
        emit('output', { text: `Failed to start process: ${err.message}`, type: 'error' });
        emit('status', 'error');
    });

    proc.on('close', (code) => {
        clearTimeout(timer);
        clearInterval(pollTimer);
        // Only update status if this is still the active run
        if (activeRuns.get(projectId)?.proc === proc) {
            activeRuns.delete(projectId);
            emit('output', {
                text: `Process exited with code ${code ?? 0}.`,
                type: code === 0 ? 'system' : 'error',
            });
            emit('status', code === 0 ? 'stopped' : 'error');
        }
    });

    return { mode: 'node', entryFile, previewUrl: null };
}

export function handlePreviewRequest(req, res) {
    const projectId = req.params.projectId;
    const run = activeRuns.get(projectId);
    if (!run) {
        return res.status(404).send('No active preview running for this project. Click Run in the editor first.');
    }

    const rawSubPath = req.params[0] || '';
    if (run.mode === 'static') {
        const rel = rawSubPath ? sanitizeRelativePath(rawSubPath) : 'index.html';
        if (!rel) return res.status(400).send('Invalid file path');
        const filePath = path.join(run.tempDir, rel);
        if (!filePath.startsWith(run.tempDir + path.sep) || !fs.existsSync(filePath)) {
            return res.status(404).send('File not found in project preview.');
        }
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        return fs.createReadStream(filePath).pipe(res);
    }

    if (run.mode === 'node' && run.port) {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        const targetPath = `/${rawSubPath}${query}`;
        const proxyReq = http.request(
            {
                hostname: '127.0.0.1',
                port: run.port,
                path: targetPath,
                method: req.method,
                headers: {
                    ...req.headers,
                    host: `127.0.0.1:${run.port}`,
                },
            },
            (proxyRes) => {
                res.status(proxyRes.statusCode || 200);
                for (const [k, v] of Object.entries(proxyRes.headers)) {
                    if (v !== undefined) {
                        res.setHeader(k, v);
                    }
                }
                proxyRes.pipe(res);
            }
        );

        proxyReq.on('error', () => {
            if (!res.headersSent) {
                res.status(502).send('Preview server is not responding yet.');
            }
        });

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            if (req.body && Object.keys(req.body).length > 0 && req.headers['content-type']?.includes('application/json')) {
                proxyReq.write(JSON.stringify(req.body));
                proxyReq.end();
            } else {
                req.pipe(proxyReq);
            }
        } else {
            proxyReq.end();
        }
        return;
    }

    return res.status(404).send('Preview unavailable.');
}

process.on('exit', () => {
    for (const id of activeRuns.keys()) {
        stopProjectRun(id);
    }
});
