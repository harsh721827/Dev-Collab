import userModel from '../models/user.model.js';
import { usersStore } from './store.js';

const DEFAULT_COLLABORATORS = [
    { email: 'alex@devcollab.dev', password: process.env.ALEX_DEMO_PASSWORD || 'alex123' },
    { email: 'maya@devcollab.dev', password: process.env.MAYA_DEMO_PASSWORD || 'maya123' },
];

async function seedDefaultCollaborators() {
    for (const { email, password } of DEFAULT_COLLABORATORS) {
        const exists = Array.from(usersStore.values()).some((u) => u.email === email);
        if (exists) continue;
        const hashedPassword = await userModel.hashPassword(password);
        await userModel.create({ email, password: hashedPassword });
    }
}

function connect() {
    if (process.env.MONGODB_URI) {
        console.log('MONGODB_URI configured, using in-memory store fallback in this environment.');
    } else {
        console.log('Using in-memory data store (set MONGODB_URI or provision a database for persistence).');
    }
    seedDefaultCollaborators().catch((err) => {
        console.warn('Could not seed default collaborators:', err?.message || err);
    });
}

export default connect;
