import jwt from 'jsonwebtoken';
import redisClient from '../services/redis.service.js';
import userModel from '../models/user.model.js';
import { getJwtSecret } from '../config/jwt.js';

export const authUser = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        const token = req.cookies?.token || (authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null);

        if (!token) {
            return res.status(401).send({ error: 'Unauthorized User' });
        }

        const isBlackListed = await redisClient.get(token);
        if (isBlackListed) {
            res.cookie('token', '');
            return res.status(401).send({ error: 'Unauthorized User' });
        }

        const decoded = jwt.verify(token, getJwtSecret());
        const existingUser = await userModel.findOne({ email: decoded.email });
        if (!existingUser) {
            return res.status(401).send({ error: 'Unauthorized User' });
        }

        req.user = { _id: existingUser._id, email: existingUser.email };
        next();
    } catch (error) {
        console.log(error.message);
        res.status(401).send({ error: 'Unauthorized User' });
    }
};
