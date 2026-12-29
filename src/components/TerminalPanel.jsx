import React, { useEffect, useRef } from 'react';

const STATUS_BADGE = {
    idle: { label: 'Idle', className: 'bg-slate-700 text-slate-300' },
    installing: { label: 'Installing', className: 'bg-amber-500/20 text-amber-300' },
    running: { label: 'Running', className: 'bg-emerald-500/20 text-emerald-300' },
    stopped: { label: 'Stopped', className: 'bg-slate-700 text-slate-300' },
    error: { label: 'Error', className: 'bg-rose-500/20 text-rose-300' },
};

const TerminalPanel = ({ logs, status, isOpen, onToggle, onClear, onStop }) => {
    const endRef = useRef(null);
    const badge = STATUS_BADGE[status] || STATUS_BADGE.idle;

    useEffect(() => {
        if (isOpen && endRef.current) {
            endRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [logs, isOpen]);

    return (
        <div
            className={`border-t border-slate-700 bg-[#1e222a] text-slate-200 flex flex-col shrink-0 transition-all ${
                isOpen ? 'h-48' : 'h-9'
            }`}
        >
            <div className="flex items-center justify-between px-3 h-9 bg-[#242933] border-b border-slate-700/60 shrink-0">
                <button
                    type="button"
                    onClick={onToggle}
                    className="flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer"
                >
                    <i className="ri-terminal-box-line text-sky-400"></i>
                    <span>Terminal</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide ${badge.className}`}>
                        {badge.label}
                    </span>
                    <i className={`ri-arrow-${isOpen ? 'down' : 'up'}-s-line text-slate-400`}></i>
                </button>
                <div className="flex items-center gap-1.5">
                    {(status === 'running' || status === 'installing') && (
                        <button
                            type="button"
                            onClick={onStop}
                            className="px-2 py-0.5 text-[11px] rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer flex items-center gap-1"
                        >
                            <i className="ri-stop-circle-line"></i>
                            Stop
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClear}
                        className="px-2 py-0.5 text-[11px] rounded text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
                        title="Clear terminal"
                    >
                        Clear
                    </button>
                </div>
            </div>

            {isOpen && (
                <div className="flex-grow overflow-auto p-3 font-mono text-xs leading-5 whitespace-pre-wrap text-slate-300">
                    {logs.length === 0 ? (
                        <div className="text-slate-500">
                            Ready. Click <span className="text-slate-300">Run</span> to install dependencies and start the project inside WebContainer.
                        </div>
                    ) : (
                        logs.map((line, idx) => (
                            <div
                                key={idx}
                                className={
                                    line.type === 'error'
                                        ? 'text-rose-400'
                                        : line.type === 'system'
                                          ? 'text-sky-400'
                                          : 'text-slate-300'
                                }
                            >
                                {line.text}
                            </div>
                        ))
                    )}
                    <div ref={endRef} />
                </div>
            )}
        </div>
    );
};

export default TerminalPanel;
