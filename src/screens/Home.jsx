import React, { useContext, useState, useEffect, useMemo } from 'react';
import { UserContext } from '../context/user.context';
import axios from '../config/axios';
import { useNavigate } from 'react-router-dom';

function formatRelativeTime(iso) {
    if (!iso) return 'Just now';
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

const Home = () => {
    const { user, setUser } = useContext(UserContext);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [projectName, setProjectName] = useState('');
    const [projects, setProjects] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [error, setError] = useState('');

    const navigate = useNavigate();

    function logoutHandler() {
        axios
            .get('/users/logout')
            .catch(() => {})
            .finally(() => {
                localStorage.removeItem('token');
                setUser(null);
                navigate('/login');
            });
    }

    function createProject(e) {
        e.preventDefault();
        setError('');

        axios
            .post('/projects/create', {
                name: projectName,
            })
            .then((res) => {
                setProjects((prev) => [res.data, ...prev]);
                setProjectName('');
                setIsModalOpen(false);
            })
            .catch((err) => {
                const msg =
                    typeof err.response?.data === 'string'
                        ? err.response.data
                        : err.response?.data?.error || 'Could not create project.';
                setError(msg);
            });
    }

    function deleteProjectHandler(projectId) {
        axios
            .delete(`/projects/${projectId}`)
            .then(() => {
                setProjects((prev) => prev.filter((p) => p._id !== projectId));
                setConfirmDeleteId(null);
            })
            .catch((err) => {
                console.log(err);
                setConfirmDeleteId(null);
            });
    }

    useEffect(() => {
        axios
            .get('/projects/all')
            .then((res) => {
                setProjects(res.data.projects || []);
            })
            .catch((err) => {
                console.log(err);
            });
    }, [user]);

    const filteredProjects = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return projects;
        return projects.filter((p) => p.name.toLowerCase().includes(q));
    }, [projects, searchQuery]);

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100">
            <header className="sticky top-0 z-10 border-b border-slate-800 bg-slate-900/90 backdrop-blur px-6 py-3 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-400">
                        <i className="ri-code-s-slash-line text-lg"></i>
                    </div>
                    <div>
                        <h1 className="font-semibold text-base leading-tight">Dev Collab</h1>
                        <p className="text-xs text-slate-400">Collaborative AI coding studio</p>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-md bg-slate-800/80 border border-slate-700 text-xs text-slate-300">
                        <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                        <span>{user?.email}</span>
                    </div>
                    <button
                        onClick={logoutHandler}
                        className="px-3 py-1.5 text-sm bg-slate-800 border border-slate-700 text-slate-200 rounded-md hover:bg-slate-700 cursor-pointer flex items-center gap-1.5"
                    >
                        <i className="ri-logout-box-r-line"></i>
                        <span>Logout</span>
                    </button>
                </div>
            </header>

            <main className="max-w-6xl mx-auto px-6 py-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                    <div>
                        <h2 className="text-xl font-semibold text-white">Your Projects</h2>
                        <p className="text-sm text-slate-400 mt-0.5">
                            {projects.length} {projects.length === 1 ? 'workspace' : 'workspaces'} ready for live collaboration
                        </p>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="relative">
                            <i className="ri-search-line absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search projects..."
                                className="pl-9 pr-3 py-2 text-sm rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                            />
                        </div>
                        <button
                            onClick={() => {
                                setError('');
                                setIsModalOpen(true);
                            }}
                            className="px-4 py-2 text-sm font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md cursor-pointer flex items-center gap-1.5 shrink-0"
                        >
                            <i className="ri-add-line text-base"></i>
                            <span>New Project</span>
                        </button>
                    </div>
                </div>

                {filteredProjects.length === 0 ? (
                    <div className="border border-dashed border-slate-800 rounded-xl p-12 text-center bg-slate-900/40">
                        <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-slate-800 flex items-center justify-center text-sky-400">
                            <i className="ri-folder-add-line text-2xl"></i>
                        </div>
                        <h3 className="text-base font-medium text-white">
                            {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
                        </h3>
                        <p className="text-sm text-slate-400 mt-1 mb-4">
                            {projects.length === 0
                                ? 'Create a workspace to collaborate in real time, chat with @ai, and run code in the browser.'
                                : 'Try a different search term.'}
                        </p>
                        {projects.length === 0 && (
                            <button
                                onClick={() => setIsModalOpen(true)}
                                className="px-4 py-2 text-sm font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md cursor-pointer"
                            >
                                Create your first project
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredProjects.map((proj) => {
                            const fileCount = Object.keys(proj.fileTree || {}).length;
                            const msgCount = Array.isArray(proj.messages) ? proj.messages.length : 0;
                            const isConfirming = confirmDeleteId === proj._id;

                            return (
                                <div
                                    key={proj._id}
                                    className="group relative flex flex-col justify-between p-5 rounded-xl bg-slate-900 border border-slate-800 hover:border-sky-500/50 transition-colors"
                                >
                                    <div
                                        onClick={() =>
                                            navigate('/project', {
                                                state: { project: proj },
                                            })
                                        }
                                        className="cursor-pointer"
                                    >
                                        <div className="flex items-start justify-between gap-2 mb-3">
                                            <div className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center text-sky-400">
                                                <i className="ri-folder-3-line text-lg"></i>
                                            </div>
                                            <span className="text-[11px] text-slate-500">
                                                {formatRelativeTime(proj.updatedAt)}
                                            </span>
                                        </div>

                                        <h3 className="font-semibold text-base text-white group-hover:text-sky-300 transition-colors truncate">
                                            {proj.name}
                                        </h3>

                                        <div className="flex items-center gap-4 mt-4 text-xs text-slate-400">
                                            <span className="flex items-center gap-1">
                                                <i className="ri-group-line"></i>
                                                {proj.users.length}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <i className="ri-file-code-line"></i>
                                                {fileCount} {fileCount === 1 ? 'file' : 'files'}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <i className="ri-message-3-line"></i>
                                                {msgCount}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                navigate('/project', {
                                                    state: { project: proj },
                                                })
                                            }
                                            className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer flex items-center gap-1"
                                        >
                                            <span>Open workspace</span>
                                            <i className="ri-arrow-right-line"></i>
                                        </button>

                                        {isConfirming ? (
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => deleteProjectHandler(proj._id)}
                                                    className="px-2 py-0.5 text-[11px] rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                                                >
                                                    Delete
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteId(null)}
                                                    className="px-2 py-0.5 text-[11px] rounded bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => setConfirmDeleteId(proj._id)}
                                                className="text-slate-500 hover:text-rose-400 cursor-pointer p-1"
                                                title="Delete project"
                                            >
                                                <i className="ri-delete-bin-line text-sm"></i>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>

            {isModalOpen && (
                <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                    <div className="bg-slate-900 border border-slate-700 p-6 rounded-xl shadow-2xl w-full max-w-md">
                        <h2 className="text-lg font-semibold text-white mb-1">Create New Project</h2>
                        <p className="text-xs text-slate-400 mb-4">
                            Projects save chat history, files, and collaborators automatically.
                        </p>
                        <form onSubmit={createProject}>
                            <div className="mb-4">
                                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                                    Project Name
                                </label>
                                <input
                                    onChange={(e) => setProjectName(e.target.value)}
                                    value={projectName}
                                    type="text"
                                    placeholder="e.g. express-api-starter"
                                    className="block w-full px-3 py-2 text-sm bg-slate-800 border border-slate-700 rounded-md text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                                    autoFocus
                                    required
                                />
                            </div>
                            {error && <p className="text-rose-400 text-xs mb-3">{error}</p>}
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    className="px-4 py-2 text-sm bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md cursor-pointer"
                                    onClick={() => setIsModalOpen(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 text-sm font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md cursor-pointer"
                                >
                                    Create
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Home;
