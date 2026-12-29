import React, { useState, useEffect, useContext, useRef, useCallback } from 'react';
import { UserContext } from '../context/user.context';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from '../config/axios';
import {
    initializeSocket,
    receiveMessage,
    removeMessageListener,
    sendMessage,
    disconnectSocket,
} from '../config/socket';
import Markdown from 'markdown-to-jsx';
import hljs from 'highlight.js';
import { getWebContainer } from '../config/webContainer';
import CodeEditor from '../components/CodeEditor';
import TerminalPanel from '../components/TerminalPanel';

const STARTER_PROMPTS = [
    '@ai create an express server with app.js and package.json',
    '@ai build a simple html/css/js todo app',
    '@ai explain REST API status codes',
];

function stripAnsi(str) {
    return String(str ?? '').replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '');
}

function getFileIcon(filename) {
    const ext = String(filename || '').split('.').pop()?.toLowerCase();
    switch (ext) {
        case 'js':
        case 'jsx':
        case 'mjs':
            return 'ri-javascript-line text-amber-400';
        case 'ts':
        case 'tsx':
            return 'ri-code-s-slash-line text-sky-400';
        case 'json':
            return 'ri-braces-line text-emerald-400';
        case 'html':
            return 'ri-html5-line text-orange-400';
        case 'css':
            return 'ri-css3-line text-blue-400';
        case 'md':
            return 'ri-markdown-line text-slate-300';
        default:
            return 'ri-file-code-line text-slate-400';
    }
}

function formatMessageTime(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function SyntaxHighlightedCode(props) {
    const ref = useRef(null);

    React.useEffect(() => {
        if (ref.current && props.className?.includes('lang-')) {
            hljs.highlightElement(ref.current);
            ref.current.removeAttribute('data-highlighted');
        }
    }, [props.className, props.children]);

    return <code {...props} ref={ref} />;
}

function parseAiMessage(raw) {
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            return parsed;
        }
    } catch {
        // Fallback when response is plain text
    }
    return { text: String(raw ?? '') };
}

const Project = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const initialProject = location.state?.project ?? null;

    const { user, setUser } = useContext(UserContext);
    const [project, setProject] = useState(initialProject);
    const [isSidePanelOpen, setIsSidePanelOpen] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedUserId, setSelectedUserId] = useState(new Set());
    const [users, setUsers] = useState([]);

    const [message, setMessage] = useState('');
    const [messages, setMessages] = useState(initialProject?.messages || []);
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [typingUsers, setTypingUsers] = useState([]);
    const [isAiGenerating, setIsAiGenerating] = useState(false);
    const typingTimerRef = useRef(null);
    const messageBox = useRef(null);

    const [fileTree, setFileTree] = useState(initialProject?.fileTree || {});
    const [currentFile, setCurrentFile] = useState(null);
    const [openFiles, setOpenFiles] = useState([]);
    const [isCreatingFile, setIsCreatingFile] = useState(false);
    const [newFileName, setNewFileName] = useState('');
    const [saveStatus, setSaveStatus] = useState('saved');

    const [webContainer, setWebContainer] = useState(null);
    const [iframeUrl, setIframeUrl] = useState(null);
    const [runProcess, setRunProcess] = useState(null);
    const [runMode, setRunMode] = useState(null); // 'webcontainer' | 'server' | null
    const [runStatus, setRunStatus] = useState('idle');
    const [terminalLogs, setTerminalLogs] = useState([]);
    const [isTerminalOpen, setIsTerminalOpen] = useState(false);
    const saveDebounceRef = useRef(null);
    const previewIframeRef = useRef(null);

    const appendLog = useCallback((text, type = 'stdout') => {
        const cleaned = stripAnsi(text).replace(/\r/g, '');
        if (!cleaned.trim()) return;
        setTerminalLogs((prev) => [...prev.slice(-300), { text: cleaned, type }]);
    }, []);

    const logoutHandler = () => {
        disconnectSocket();
        axios
            .get('/users/logout')
            .catch(() => {})
            .finally(() => {
                localStorage.removeItem('token');
                setUser(null);
                navigate('/login');
            });
    };

    const handleUserClick = (id) => {
        setSelectedUserId((prevSelectedUserId) => {
            const next = new Set(prevSelectedUserId);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    function addCollaborators() {
        if (!project || selectedUserId.size === 0) return;

        axios
            .put('/projects/add-user', {
                projectId: project._id,
                users: Array.from(selectedUserId),
            })
            .then((res) => {
                if (res.data.project) {
                    setProject(res.data.project);
                }
                setSelectedUserId(new Set());
                setIsModalOpen(false);
            })
            .catch((err) => {
                console.log(err);
            });
    }

    const persistFileTree = useCallback(
        (ft, broadcast = true) => {
            if (!project?._id) return;
            setSaveStatus('saving');
            if (broadcast) {
                sendMessage('file-change', { fileTree: ft });
            }
            axios
                .put('/projects/update-file-tree', {
                    projectId: project._id,
                    fileTree: ft,
                })
                .then(() => {
                    setSaveStatus('saved');
                })
                .catch((err) => {
                    console.log(err);
                    setSaveStatus('error');
                });
        },
        [project?._id]
    );

    const handleEditorChange = (updatedContent) => {
        if (!currentFile) return;
        const ft = {
            ...fileTree,
            [currentFile]: {
                file: {
                    contents: updatedContent,
                },
            },
        };
        setFileTree(ft);
        setSaveStatus('unsaved');

        if (saveDebounceRef.current) {
            clearTimeout(saveDebounceRef.current);
        }
        saveDebounceRef.current = setTimeout(() => {
            persistFileTree(ft, true);
        }, 600);
    };

    const handleManualSave = () => {
        if (saveDebounceRef.current) {
            clearTimeout(saveDebounceRef.current);
        }
        persistFileTree(fileTree, true);
    };

    const handleCreateFile = (e) => {
        e.preventDefault();
        const trimmed = newFileName.trim();
        if (!trimmed) return;
        if (fileTree[trimmed]) {
            setCurrentFile(trimmed);
            setOpenFiles((prev) => [...new Set([...prev, trimmed])]);
            setNewFileName('');
            setIsCreatingFile(false);
            return;
        }
        const ft = {
            ...fileTree,
            [trimmed]: {
                file: {
                    contents: trimmed.endsWith('.json') ? '{\n  \n}\n' : '',
                },
            },
        };
        setFileTree(ft);
        setCurrentFile(trimmed);
        setOpenFiles((prev) => [...new Set([...prev, trimmed])]);
        setNewFileName('');
        setIsCreatingFile(false);
        persistFileTree(ft, true);
    };

    const handleDeleteFile = (filename) => {
        const ft = { ...fileTree };
        delete ft[filename];
        setFileTree(ft);
        const remainingTabs = openFiles.filter((f) => f !== filename);
        setOpenFiles(remainingTabs);
        if (currentFile === filename) {
            setCurrentFile(remainingTabs[0] || Object.keys(ft)[0] || null);
        }
        persistFileTree(ft, true);
    };

    const handleCloseTab = (e, filename) => {
        e.stopPropagation();
        const remaining = openFiles.filter((f) => f !== filename);
        setOpenFiles(remaining);
        if (currentFile === filename) {
            setCurrentFile(remaining[remaining.length - 1] || null);
        }
    };

    const handleExportProject = () => {
        const payload = JSON.stringify(fileTree, null, 2);
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${project?.name || 'project'}-files.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const sendTextMessage = (text) => {
        const trimmed = text.trim();
        if (!trimmed) return;

        const now = new Date().toISOString();
        sendMessage('project-message', {
            message: trimmed,
            sender: user,
            timestamp: now,
        });
        sendMessage('user-typing', false);
        setMessages((prev) => [...prev, { sender: user, message: trimmed, timestamp: now }]);
        setMessage('');
    };

    const handleMessageInputChange = (value) => {
        setMessage(value);
        sendMessage('user-typing', true);
        if (typingTimerRef.current) {
            clearTimeout(typingTimerRef.current);
        }
        typingTimerRef.current = setTimeout(() => {
            sendMessage('user-typing', false);
        }, 1200);
    };

    const handleStopProcess = () => {
        if (runMode === 'server' && project?._id) {
            axios
                .post(`/projects/${project._id}/stop`)
                .catch(() => {})
                .finally(() => {
                    setRunMode(null);
                });
            return;
        }
        if (runProcess) {
            try {
                runProcess.kill();
            } catch {
                // ignore kill error
            }
            setRunProcess(null);
            setRunMode(null);
            setRunStatus('stopped');
            appendLog('Process stopped.', 'system');
        }
    };

    const handleRunProject = async () => {
        setIsTerminalOpen(true);
        if (Object.keys(fileTree).length === 0) {
            setRunStatus('error');
            appendLog('No files to run yet. Create files or ask @ai to scaffold a project.', 'error');
            return;
        }

        // Fallback to server-side runner when WebContainer isolation isn't available (e.g. embedded preview iframe)
        if (!webContainer) {
            try {
                setRunMode('server');
                setRunStatus('installing');
                setIframeUrl(null);
                appendLog('Starting project with server runner...', 'system');
                const res = await axios.post(`/projects/${project._id}/run`, {
                    fileTree,
                    preferredFile: currentFile,
                });
                if (res.data?.previewUrl) {
                    setIframeUrl(res.data.previewUrl);
                }
            } catch (err) {
                setRunStatus('error');
                setRunMode(null);
                const msg = err.response?.data?.error || err.message || 'Failed to run project.';
                appendLog(msg, 'error');
            }
            return;
        }

        try {
            if (runProcess) {
                runProcess.kill();
                setRunProcess(null);
            }
            setRunMode('webcontainer');
            setRunStatus('installing');
            appendLog('Mounting project files into WebContainer...', 'system');
            await webContainer.mount(fileTree);

            if (fileTree['package.json']) {
                appendLog('> npm install', 'system');
                const installProcess = await webContainer.spawn('npm', ['install']);
                installProcess.output.pipeTo(
                    new WritableStream({
                        write(chunk) {
                            appendLog(chunk);
                        },
                    })
                );
                const exitCode = await installProcess.exit;
                if (exitCode !== 0) {
                    setRunStatus('error');
                    appendLog(`npm install exited with code ${exitCode}.`, 'error');
                    return;
                }
            }

            appendLog('> npm start', 'system');
            const tempRunProcess = await webContainer.spawn('npm', ['start']);
            tempRunProcess.output.pipeTo(
                new WritableStream({
                    write(chunk) {
                        appendLog(chunk);
                    },
                })
            );
            setRunProcess(tempRunProcess);
            setRunStatus('running');

            webContainer.on('server-ready', (port, url) => {
                appendLog(`Server ready on port ${port}: ${url}`, 'system');
                setIframeUrl(url);
            });
        } catch (err) {
            setRunStatus('error');
            appendLog(err?.message || 'Failed to run project.', 'error');
        }
    };

    function WriteAiMessage(rawMessage) {
        const messageObject = parseAiMessage(rawMessage);
        const fileNames = messageObject.fileTree ? Object.keys(messageObject.fileTree) : [];

        return (
            <div className="overflow-auto bg-slate-950 border border-slate-800 text-slate-100 rounded-md p-2.5 space-y-2">
                <Markdown
                    children={messageObject.text || ''}
                    options={{
                        overrides: {
                            code: SyntaxHighlightedCode,
                        },
                    }}
                />
                {fileNames.length > 0 && (
                    <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                        {fileNames.map((fn) => (
                            <button
                                key={fn}
                                type="button"
                                onClick={() => {
                                    setCurrentFile(fn);
                                    setOpenFiles((prev) => [...new Set([...prev, fn])]);
                                }}
                                className="px-2 py-0.5 text-[11px] font-mono rounded bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 cursor-pointer flex items-center gap-1"
                            >
                                <i className={getFileIcon(fn)}></i>
                                {fn}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    useEffect(() => {
        if (!initialProject?._id) {
            navigate('/');
            return;
        }

        initializeSocket(initialProject._id);

        getWebContainer()
            .then((container) => {
                setWebContainer(container);
                appendLog('WebContainer runtime ready.', 'system');
            })
            .catch(() => {
                appendLog('Runtime ready (using server-side Node.js runner).', 'system');
            });

        const handleIncomingMessage = (data) => {
            if (data.sender?._id === 'ai') {
                const parsed = parseAiMessage(data.message);
                if (parsed.fileTree) {
                    setFileTree(parsed.fileTree);
                    const keys = Object.keys(parsed.fileTree);
                    if (keys.length > 0) {
                        setCurrentFile((prev) => prev || keys[0]);
                        setOpenFiles((prev) => [...new Set([...prev, keys[0]])]);
                    }
                }
            }
            setMessages((prev) => [...prev, data]);
        };

        const handleRoomUsers = (list) => {
            setOnlineUsers(Array.isArray(list) ? list : []);
        };

        const handleTyping = ({ user: typingUser, isTyping }) => {
            if (!typingUser?.email) return;
            setTypingUsers((prev) => {
                const filtered = prev.filter((e) => e !== typingUser.email);
                return isTyping ? [...filtered, typingUser.email] : filtered;
            });
        };

        const handleFileChange = ({ fileTree: nextTree }) => {
            if (nextTree && typeof nextTree === 'object') {
                setFileTree(nextTree);
            }
        };

        const handleAiStatus = ({ generating }) => {
            setIsAiGenerating(Boolean(generating));
        };

        const handleTerminalOutput = (payload) => {
            if (payload?.text) {
                appendLog(payload.text, payload.type || 'stdout');
            }
        };

        const handleTerminalStatus = (status) => {
            if (status) {
                setRunStatus(status);
                if (status === 'stopped' || status === 'error') {
                    setRunMode((prev) => (prev === 'server' ? null : prev));
                }
            }
        };

        const handlePreviewReady = (url) => {
            if (url) {
                setIframeUrl(url);
            }
        };

        receiveMessage('project-message', handleIncomingMessage);
        receiveMessage('room-users', handleRoomUsers);
        receiveMessage('user-typing', handleTyping);
        receiveMessage('file-change', handleFileChange);
        receiveMessage('ai-status', handleAiStatus);
        receiveMessage('terminal-output', handleTerminalOutput);
        receiveMessage('terminal-status', handleTerminalStatus);
        receiveMessage('preview-ready', handlePreviewReady);

        axios
            .get(`/projects/get-project/${initialProject._id}`)
            .then((res) => {
                if (res.data.project) {
                    const loaded = res.data.project;
                    setProject(loaded);
                    const loadedTree = loaded.fileTree || {};
                    setFileTree(loadedTree);
                    setMessages(Array.isArray(loaded.messages) ? loaded.messages : []);
                    const keys = Object.keys(loadedTree);
                    if (keys.length > 0) {
                        setCurrentFile(keys[0]);
                        setOpenFiles([keys[0]]);
                    }
                }
            })
            .catch((err) => {
                console.log(err);
            });

        axios
            .get('/users/all')
            .then((res) => {
                setUsers(res.data.users || []);
            })
            .catch((err) => {
                console.log(err);
            });

        return () => {
            removeMessageListener('project-message', handleIncomingMessage);
            removeMessageListener('room-users', handleRoomUsers);
            removeMessageListener('user-typing', handleTyping);
            removeMessageListener('file-change', handleFileChange);
            removeMessageListener('ai-status', handleAiStatus);
            removeMessageListener('terminal-output', handleTerminalOutput);
            removeMessageListener('terminal-status', handleTerminalStatus);
            removeMessageListener('preview-ready', handlePreviewReady);
            disconnectSocket();
        };
    }, [initialProject?._id, navigate, appendLog]);

    useEffect(() => {
        if (webContainer && Object.keys(fileTree).length > 0) {
            webContainer.mount(fileTree).catch(() => {});
        }
    }, [webContainer, fileTree]);

    useEffect(() => {
        if (messageBox.current) {
            messageBox.current.scrollTop = messageBox.current.scrollHeight;
        }
    }, [messages, isAiGenerating, typingUsers]);

    if (!project) {
        return null;
    }

    const onlineUserIds = new Set(onlineUsers.map((u) => u._id));
    const fileKeys = Object.keys(fileTree);

    return (
        <main className="h-screen w-screen flex bg-slate-950 text-slate-100 overflow-hidden">
            {/* Left Chat & Collaboration Panel */}
            <section className="relative flex flex-col h-screen w-96 shrink-0 border-r border-slate-800 bg-slate-900">
                <header className="flex justify-between items-center px-3 h-12 shrink-0 bg-slate-900 border-b border-slate-800">
                    <div className="flex items-center gap-2 min-w-0">
                        <button
                            onClick={() => navigate('/')}
                            title="Back to projects"
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                        >
                            <i className="ri-arrow-left-line"></i>
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-sm font-semibold text-white truncate">{project.name}</h1>
                            <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                                <span>{onlineUsers.length || 1} online</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            onClick={() => {
                                setIsModalOpen(true);
                                axios
                                    .get('/users/all')
                                    .then((res) => setUsers(res.data.users || []))
                                    .catch((err) => console.log(err));
                            }}
                            title="Add collaborator"
                            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                        >
                            <i className="ri-user-add-line"></i>
                        </button>
                        <button
                            onClick={() => setIsSidePanelOpen(!isSidePanelOpen)}
                            title="Collaborators"
                            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                        >
                            <i className="ri-group-line"></i>
                        </button>
                        <button
                            onClick={logoutHandler}
                            title="Logout"
                            className="p-1.5 text-slate-300 hover:text-rose-400 hover:bg-slate-800 rounded cursor-pointer"
                        >
                            <i className="ri-logout-box-r-line"></i>
                        </button>
                    </div>
                </header>

                <div ref={messageBox} className="message-box p-3 flex-grow flex flex-col gap-2.5 overflow-auto">
                    {messages.length === 0 ? (
                        <div className="my-auto text-center space-y-3 px-2">
                            <div className="w-10 h-10 mx-auto rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
                                <i className="ri-sparkling-2-line text-xl"></i>
                            </div>
                            <p className="text-xs text-slate-400">
                                Chat with teammates or mention <span className="text-sky-400 font-mono">@ai</span> to generate code directly into the editor.
                            </p>
                            <div className="flex flex-col gap-1.5">
                                {STARTER_PROMPTS.map((prompt) => (
                                    <button
                                        key={prompt}
                                        type="button"
                                        onClick={() => sendTextMessage(prompt)}
                                        className="text-left text-[11px] px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/70 text-slate-300 cursor-pointer"
                                    >
                                        {prompt}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        messages.map((msg, index) => {
                            const isAi = msg.sender?._id === 'ai';
                            const isSelf = msg.sender?._id == user?._id?.toString();

                            return (
                                <div
                                    key={index}
                                    className={`${isAi ? 'max-w-[95%]' : 'max-w-[82%]'} ${
                                        isSelf ? 'ml-auto' : ''
                                    } flex flex-col gap-1`}
                                >
                                    <div className={`flex items-center gap-2 text-[10px] text-slate-500 ${isSelf ? 'justify-end' : ''}`}>
                                        <span className={isAi ? 'text-sky-400 font-medium' : ''}>
                                            {isAi ? 'Gemini AI' : msg.sender?.email}
                                        </span>
                                        {msg.timestamp && <span>{formatMessageTime(msg.timestamp)}</span>}
                                    </div>
                                    <div
                                        className={`text-sm rounded-lg ${
                                            isAi
                                                ? ''
                                                : isSelf
                                                  ? 'bg-sky-600 text-white px-3 py-2'
                                                  : 'bg-slate-800 text-slate-100 px-3 py-2'
                                        }`}
                                    >
                                        {isAi ? WriteAiMessage(msg.message) : <p className="whitespace-pre-wrap">{msg.message}</p>}
                                    </div>
                                </div>
                            );
                        })
                    )}

                    {isAiGenerating && (
                        <div className="flex items-center gap-2 text-xs text-sky-400 px-2 py-1">
                            <i className="ri-loader-4-line animate-spin"></i>
                            <span>AI is generating code...</span>
                        </div>
                    )}
                </div>

                {typingUsers.length > 0 && (
                    <div className="px-3 py-1 text-[11px] text-slate-400 bg-slate-900 border-t border-slate-800/60">
                        {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
                    </div>
                )}

                <div className="p-2.5 border-t border-slate-800 bg-slate-900 flex gap-2 shrink-0">
                    <input
                        value={message}
                        onChange={(e) => handleMessageInputChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                sendTextMessage(message);
                            }
                        }}
                        className="px-3 py-2 text-sm rounded-md bg-slate-800 border border-slate-700 text-white placeholder-slate-500 outline-none focus:ring-2 focus:ring-sky-500/50 flex-grow"
                        type="text"
                        placeholder="Message or @ai prompt..."
                    />
                    <button
                        onClick={() => sendTextMessage(message)}
                        className="px-3.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                        title="Send message"
                    >
                        <i className="ri-send-plane-fill"></i>
                    </button>
                </div>

                {/* Collaborators Drawer */}
                <div
                    className={`w-full h-full flex flex-col bg-slate-900 absolute inset-0 z-20 transition-transform ${
                        isSidePanelOpen ? 'translate-x-0' : '-translate-x-full'
                    }`}
                >
                    <header className="flex justify-between items-center px-4 h-12 border-b border-slate-800">
                        <h2 className="font-semibold text-sm text-white">
                            Collaborators ({project.users?.length || 0})
                        </h2>
                        <button
                            onClick={() => setIsSidePanelOpen(false)}
                            className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                        >
                            <i className="ri-close-line text-lg"></i>
                        </button>
                    </header>
                    <div className="p-3 flex flex-col gap-2 overflow-auto">
                        {project.users &&
                            project.users.map((collaborator) => {
                                const id = collaborator._id || collaborator;
                                const email = collaborator.email || collaborator;
                                const isOnline = onlineUserIds.has(id);
                                return (
                                    <div
                                        key={id}
                                        className="p-2.5 rounded-lg bg-slate-800/60 border border-slate-800 flex gap-3 items-center"
                                    >
                                        <div className="relative w-8 h-8 rounded-full flex items-center justify-center bg-slate-700 text-slate-200 shrink-0">
                                            <i className="ri-user-fill text-sm"></i>
                                            <span
                                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${
                                                    isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                                                }`}
                                            ></span>
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm text-white truncate">{email}</p>
                                            <p className={`text-[11px] ${isOnline ? 'text-emerald-400' : 'text-slate-500'}`}>
                                                {isOnline ? 'Online' : 'Offline'}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                    </div>
                </div>
            </section>

            {/* Right Workspace: Explorer + Editor/Terminal + Preview */}
            <section className="flex-grow flex min-w-0 h-full">
                {/* File Explorer */}
                <aside className="w-56 shrink-0 h-full bg-[#242933] border-r border-slate-800 flex flex-col">
                    <div className="h-12 px-3 flex items-center justify-between border-b border-slate-800 shrink-0">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Files ({fileKeys.length})
                        </span>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setIsCreatingFile((v) => !v)}
                                className="p-1 text-slate-400 hover:text-white hover:bg-slate-700 rounded cursor-pointer"
                                title="New file"
                            >
                                <i className="ri-file-add-line text-sm"></i>
                            </button>
                            {fileKeys.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleExportProject}
                                    className="p-1 text-slate-400 hover:text-white hover:bg-slate-700 rounded cursor-pointer"
                                    title="Export files as JSON"
                                >
                                    <i className="ri-download-2-line text-sm"></i>
                                </button>
                            )}
                        </div>
                    </div>

                    {isCreatingFile && (
                        <form onSubmit={handleCreateFile} className="p-2 border-b border-slate-800">
                            <input
                                type="text"
                                value={newFileName}
                                onChange={(e) => setNewFileName(e.target.value)}
                                placeholder="filename.js"
                                autoFocus
                                onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                        setIsCreatingFile(false);
                                        setNewFileName('');
                                    }
                                }}
                                className="w-full px-2 py-1 text-xs font-mono bg-slate-900 border border-sky-500/60 rounded text-white outline-none"
                            />
                        </form>
                    )}

                    <div className="flex-grow overflow-auto py-1">
                        {fileKeys.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-slate-500">
                                No files yet. Click <span className="text-slate-300">+</span> or ask{' '}
                                <span className="text-sky-400 font-mono">@ai</span> to create files.
                            </div>
                        ) : (
                            fileKeys.map((file) => (
                                <div
                                    key={file}
                                    onClick={() => {
                                        setCurrentFile(file);
                                        setOpenFiles((prev) => [...new Set([...prev, file])]);
                                    }}
                                    className={`group px-3 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                                        currentFile === file
                                            ? 'bg-slate-700/70 text-white'
                                            : 'text-slate-300 hover:bg-slate-800/70'
                                    }`}
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        <i className={getFileIcon(file)}></i>
                                        <span className="truncate font-mono">{file}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteFile(file);
                                        }}
                                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 cursor-pointer"
                                        title={`Delete ${file}`}
                                    >
                                        <i className="ri-delete-bin-6-line"></i>
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                </aside>

                {/* Editor & Terminal */}
                <div className="flex flex-col flex-grow min-w-0 h-full bg-[#2e3440]">
                    <div className="h-12 bg-[#1e222a] border-b border-slate-800 flex items-center justify-between shrink-0">
                        <div className="flex items-center h-full overflow-x-auto min-w-0">
                            {openFiles.map((file) => (
                                <div
                                    key={file}
                                    onClick={() => setCurrentFile(file)}
                                    className={`h-full px-3 flex items-center gap-2 text-xs font-mono border-r border-slate-800 cursor-pointer shrink-0 ${
                                        currentFile === file
                                            ? 'bg-[#2e3440] text-white border-t-2 border-t-sky-400'
                                            : 'text-slate-400 hover:bg-slate-800/50'
                                    }`}
                                >
                                    <i className={getFileIcon(file)}></i>
                                    <span>{file}</span>
                                    <button
                                        type="button"
                                        onClick={(e) => handleCloseTab(e, file)}
                                        className="text-slate-500 hover:text-white cursor-pointer"
                                        title="Close tab"
                                    >
                                        <i className="ri-close-line"></i>
                                    </button>
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center gap-2 px-3 shrink-0">
                            <span className="text-[11px] text-slate-400 hidden md:inline">
                                {saveStatus === 'saving'
                                    ? 'Saving...'
                                    : saveStatus === 'unsaved'
                                      ? 'Unsaved'
                                      : saveStatus === 'error'
                                        ? 'Save failed'
                                        : 'Saved'}
                            </span>
                            {currentFile && (
                                <button
                                    type="button"
                                    onClick={handleManualSave}
                                    className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded cursor-pointer flex items-center gap-1"
                                    title="Save (Ctrl/Cmd+S)"
                                >
                                    <i className="ri-save-line"></i>
                                    <span className="hidden sm:inline">Save</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={handleRunProject}
                                className="px-3 py-1.5 text-xs font-medium bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded cursor-pointer flex items-center gap-1"
                            >
                                <i className="ri-play-fill"></i>
                                <span>Run</span>
                            </button>
                        </div>
                    </div>

                    <div className="flex-grow min-h-0 flex flex-col">
                        {currentFile && fileTree[currentFile] ? (
                            <CodeEditor
                                filename={currentFile}
                                value={fileTree[currentFile].file?.contents ?? ''}
                                onChange={handleEditorChange}
                                onSave={handleManualSave}
                            />
                        ) : (
                            <div className="flex-grow flex flex-col items-center justify-center text-slate-500 gap-2 p-6 text-center">
                                <i className="ri-code-box-line text-4xl text-slate-600"></i>
                                <p className="text-sm text-slate-400">Select or create a file to start editing</p>
                                <p className="text-xs">
                                    Tip: Ask <span className="text-sky-400 font-mono">@ai create an express server</span> in the chat
                                </p>
                            </div>
                        )}
                    </div>

                    <TerminalPanel
                        logs={terminalLogs}
                        status={runStatus}
                        isOpen={isTerminalOpen}
                        onToggle={() => setIsTerminalOpen((v) => !v)}
                        onClear={() => setTerminalLogs([])}
                        onStop={handleStopProcess}
                    />
                </div>

                {/* Live Preview Panel */}
                {iframeUrl && (
                    <div className="flex w-96 shrink-0 flex-col h-full border-l border-slate-800 bg-white">
                        <div className="h-12 px-2 bg-slate-900 border-b border-slate-800 flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => {
                                    if (previewIframeRef.current) {
                                        previewIframeRef.current.src = iframeUrl;
                                    }
                                }}
                                className="p-1.5 text-slate-400 hover:text-white rounded cursor-pointer"
                                title="Reload preview"
                            >
                                <i className="ri-refresh-line"></i>
                            </button>
                            <input
                                type="text"
                                onChange={(e) => setIframeUrl(e.target.value)}
                                value={iframeUrl}
                                className="flex-grow min-w-0 px-2.5 py-1 text-xs rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono"
                            />
                            <button
                                type="button"
                                onClick={() => setIframeUrl(null)}
                                className="p-1.5 text-slate-400 hover:text-white rounded cursor-pointer"
                                title="Close preview"
                            >
                                <i className="ri-close-line"></i>
                            </button>
                        </div>
                        <iframe ref={previewIframeRef} src={iframeUrl} className="w-full h-full bg-white" title="Live preview"></iframe>
                    </div>
                )}
            </section>

            {/* Add Collaborators Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-30 p-4">
                    <div className="bg-slate-900 border border-slate-700 p-5 rounded-xl w-full max-w-md shadow-2xl">
                        <header className="flex justify-between items-center mb-4">
                            <h2 className="text-base font-semibold text-white">Add Collaborators</h2>
                            <button
                                onClick={() => setIsModalOpen(false)}
                                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                            >
                                <i className="ri-close-line text-lg"></i>
                            </button>
                        </header>
                        <div className="flex flex-col gap-2 mb-5 max-h-80 overflow-auto">
                            {users.length === 0 ? (
                                <p className="text-sm text-slate-400 py-4 text-center">No other users available.</p>
                            ) : (
                                users.map((u) => {
                                    const selected = selectedUserId.has(u._id);
                                    return (
                                        <div
                                            key={u._id}
                                            className={`cursor-pointer p-2.5 rounded-lg border flex gap-3 items-center transition-colors ${
                                                selected
                                                    ? 'bg-sky-500/15 border-sky-500/50 text-white'
                                                    : 'bg-slate-800/60 border-slate-800 hover:bg-slate-800 text-slate-200'
                                            }`}
                                            onClick={() => handleUserClick(u._id)}
                                        >
                                            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-slate-700 text-slate-200 shrink-0">
                                                <i className="ri-user-fill text-sm"></i>
                                            </div>
                                            <span className="text-sm flex-grow truncate">{u.email}</span>
                                            {selected && <i className="ri-check-line text-sky-400"></i>}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                        <button
                            onClick={addCollaborators}
                            disabled={selectedUserId.size === 0}
                            className="w-full py-2 text-sm font-medium bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 rounded-md cursor-pointer"
                        >
                            Add Selected ({selectedUserId.size})
                        </button>
                    </div>
                </div>
            )}
        </main>
    );
};

export default Project;
