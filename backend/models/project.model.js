import { projectsStore, usersStore, generateId, persistStore } from '../db/store.js';

const MAX_MESSAGES_PER_PROJECT = 200;

function cloneProject(doc, populateUsers = false) {
    if (!doc) return null;
    return {
        _id: doc._id,
        name: doc.name,
        users: populateUsers
            ? doc.users
                  .map((uid) => {
                      const u = usersStore.get(uid);
                      return u ? { _id: u._id, email: u.email } : null;
                  })
                  .filter(Boolean)
            : [...doc.users],
        fileTree: doc.fileTree ? structuredClone(doc.fileTree) : {},
        messages: Array.isArray(doc.messages) ? structuredClone(doc.messages) : [],
        updatedAt: doc.updatedAt || doc.createdAt || new Date().toISOString(),
    };
}

const Project = {
    async create({ name, users = [], fileTree = {}, messages = [] }) {
        const normalizedName = String(name || '').trim().toLowerCase();
        if (!normalizedName) {
            throw new Error('Name is required');
        }
        for (const existing of projectsStore.values()) {
            if (existing.name === normalizedName) {
                const err = new Error('Project name already exists');
                err.code = 11000;
                throw err;
            }
        }
        const now = new Date().toISOString();
        const doc = {
            _id: generateId(),
            name: normalizedName,
            users: Array.from(new Set(users)),
            fileTree: structuredClone(fileTree),
            messages: structuredClone(messages),
            createdAt: now,
            updatedAt: now,
        };
        projectsStore.set(doc._id, doc);
        persistStore();
        return cloneProject(doc);
    },

    async find(query = {}) {
        const results = [];
        for (const existing of projectsStore.values()) {
            if (query.users && !existing.users.includes(query.users)) {
                continue;
            }
            results.push(cloneProject(existing));
        }
        return results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    },

    async findById(id) {
        return cloneProject(projectsStore.get(id) ?? null);
    },

    async appendMessage(projectId, messageEntry) {
        const target = projectsStore.get(projectId);
        if (!target) return null;
        if (!Array.isArray(target.messages)) {
            target.messages = [];
        }
        const entry = {
            ...messageEntry,
            timestamp: messageEntry.timestamp || new Date().toISOString(),
        };
        target.messages.push(entry);
        if (target.messages.length > MAX_MESSAGES_PER_PROJECT) {
            target.messages = target.messages.slice(-MAX_MESSAGES_PER_PROJECT);
        }
        target.updatedAt = entry.timestamp;
        projectsStore.set(target._id, target);
        persistStore();
        return entry;
    },

    async deleteById(projectId) {
        const existed = projectsStore.delete(projectId);
        if (existed) {
            persistStore();
        }
        return existed;
    },

    findOne(query = {}) {
        const findMatch = () => {
            for (const existing of projectsStore.values()) {
                if (query._id && existing._id !== query._id) {
                    continue;
                }
                if (query.users && !existing.users.includes(query.users)) {
                    continue;
                }
                return existing;
            }
            return null;
        };

        const doc = findMatch();
        const promise = Promise.resolve(cloneProject(doc));
        promise.populate = async (field) => {
            if (field === 'users') {
                return cloneProject(doc, true);
            }
            return cloneProject(doc);
        };
        return promise;
    },

    async findOneAndUpdate(query = {}, update = {}) {
        let target = null;
        for (const existing of projectsStore.values()) {
            if (query._id && existing._id !== query._id) {
                continue;
            }
            target = existing;
            break;
        }
        if (!target) return null;

        if (update.$addToSet?.users?.$each) {
            const merged = new Set([...target.users, ...update.$addToSet.users.$each]);
            target.users = Array.from(merged);
        }
        if (update.fileTree !== undefined) {
            target.fileTree = structuredClone(update.fileTree);
        }
        target.updatedAt = new Date().toISOString();

        projectsStore.set(target._id, target);
        persistStore();
        return cloneProject(target, true);
    },
};

export default Project;
