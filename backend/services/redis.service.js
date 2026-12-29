// MOCKED — in-memory token blacklist, data lost on container restart
const store = new Map();

const redisClient = {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
        store.set(key, value);
        return 'OK';
    },
    del: async (key) => store.delete(key),
    incr: async (key) => {
        const next = (Number(store.get(key)) || 0) + 1;
        store.set(key, next);
        return next;
    },
    on: () => redisClient,
};

export default redisClient;
