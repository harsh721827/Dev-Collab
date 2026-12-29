import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data.json');

export const usersStore = new Map();
export const projectsStore = new Map();

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export function generateId() {
    return crypto.randomBytes(12).toString('hex');
}

export function isValidId(id) {
    return typeof id === 'string' && OBJECT_ID_REGEX.test(id);
}

let saveTimer = null;

function flushToDisk() {
    try {
        const payload = {
            users: Array.from(usersStore.values()),
            projects: Array.from(projectsStore.values()),
        };
        const tmpFile = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf-8');
        fs.renameSync(tmpFile, DATA_FILE);
    } catch (err) {
        console.warn('Could not persist local data store:', err?.message || err);
    }
}

export function persistStore() {
    if (saveTimer) {
        clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
        saveTimer = null;
        flushToDisk();
    }, 50);
}

export function loadStore() {
    try {
        if (!fs.existsSync(DATA_FILE)) return;
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.users)) {
            for (const user of parsed.users) {
                if (user?._id && user?.email) {
                    usersStore.set(user._id, user);
                }
            }
        }
        if (Array.isArray(parsed.projects)) {
            for (const project of parsed.projects) {
                if (project?._id && project?.name) {
                    projectsStore.set(project._id, {
                        ...project,
                        users: Array.isArray(project.users) ? project.users : [],
                        fileTree: project.fileTree && typeof project.fileTree === 'object' ? project.fileTree : {},
                        messages: Array.isArray(project.messages) ? project.messages : [],
                    });
                }
            }
        }
        console.log(`Loaded ${usersStore.size} users and ${projectsStore.size} projects from local store.`);
    } catch (err) {
        console.warn('Could not load local data store:', err?.message || err);
    }
}

// Load immediately when store module is imported
loadStore();
