import projectModel from '../models/project.model.js';
import { isValidId } from '../db/store.js';

export const createProject = async ({ name, userId }) => {
    if (!name) {
        throw new Error('Name is required');
    }
    if (!userId) {
        throw new Error('UserId is required');
    }

    return await projectModel.create({
        name,
        users: [userId],
    });
};

export const getAllProjectByUserId = async ({ userId }) => {
    if (!userId) {
        throw new Error('UserId is required');
    }

    return await projectModel.find({
        users: userId,
    });
};

export const addUsersToProject = async ({ projectId, users, userId }) => {
    if (!projectId) {
        throw new Error('projectId is required');
    }
    if (!isValidId(projectId)) {
        throw new Error('Invalid projectId');
    }
    if (!users) {
        throw new Error('users are required');
    }
    if (!Array.isArray(users) || users.some((id) => !isValidId(id))) {
        throw new Error('Invalid userId(s) in users array');
    }
    if (!userId) {
        throw new Error('userId is required');
    }
    if (!isValidId(userId)) {
        throw new Error('Invalid userId');
    }

    const project = await projectModel.findOne({
        _id: projectId,
        users: userId,
    });

    if (!project) {
        throw new Error('User does not belong to this project');
    }

    return await projectModel.findOneAndUpdate(
        { _id: projectId },
        { $addToSet: { users: { $each: users } } },
        { new: true }
    );
};

export const getProjectById = async ({ projectId }) => {
    if (!projectId) {
        throw new Error('projectId is required');
    }
    if (!isValidId(projectId)) {
        throw new Error('Invalid projectId');
    }

    return await projectModel.findOne({ _id: projectId }).populate('users');
};

export const updateFileTree = async ({ projectId, fileTree }) => {
    if (!projectId) {
        throw new Error('projectId is required');
    }
    if (!isValidId(projectId)) {
        throw new Error('Invalid projectId');
    }
    if (!fileTree) {
        throw new Error('fileTree is required');
    }

    return await projectModel.findOneAndUpdate(
        { _id: projectId },
        { fileTree },
        { new: true }
    );
};

export const deleteProject = async ({ projectId, userId }) => {
    if (!isValidId(projectId)) {
        throw new Error('Invalid projectId');
    }
    const project = await projectModel.findOne({
        _id: projectId,
        users: userId,
    });
    if (!project) {
        throw new Error('Project not found or unauthorized');
    }
    return await projectModel.deleteById(projectId);
};
