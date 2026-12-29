import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { usersStore, generateId, persistStore } from '../db/store.js';
import { getJwtSecret } from '../config/jwt.js';

function toPublicUser(doc) {
    return {
        _id: doc._id,
        email: doc.email,
    };
}

function hydrateUser(doc) {
    if (!doc) return null;
    const publicDoc = { ...doc };
    return {
        ...publicDoc,
        _doc: publicDoc,
        async isValidPassword(password) {
            return await bcrypt.compare(password, doc.password);
        },
        generateJWT() {
            return jwt.sign(
                { _id: doc._id, email: doc.email },
                getJwtSecret(),
                { expiresIn: '24h' }
            );
        },
        toJSON() {
            return toPublicUser(doc);
        },
    };
}

const User = {
    async hashPassword(password) {
        return await bcrypt.hash(password, 10);
    },

    async create({ email, password }) {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (normalizedEmail.length < 6 || normalizedEmail.length > 50) {
            throw new Error('Email must be between 6 and 50 characters long');
        }
        for (const existing of usersStore.values()) {
            if (existing.email === normalizedEmail) {
                throw new Error('User with this email already exists');
            }
        }
        const doc = {
            _id: generateId(),
            email: normalizedEmail,
            password,
        };
        usersStore.set(doc._id, doc);
        persistStore();
        return hydrateUser(doc);
    },

    async findOne(query = {}) {
        for (const existing of usersStore.values()) {
            if (query.email && existing.email !== String(query.email).trim().toLowerCase()) {
                continue;
            }
            if (query._id && existing._id !== query._id) {
                continue;
            }
            return hydrateUser(existing);
        }
        return null;
    },

    async findById(id) {
        return hydrateUser(usersStore.get(id) ?? null);
    },

    async find(query = {}) {
        const results = [];
        const excludeId = query._id?.$ne;
        for (const existing of usersStore.values()) {
            if (excludeId && existing._id === excludeId) {
                continue;
            }
            results.push(toPublicUser(existing));
        }
        return results;
    },
};

export default User;
