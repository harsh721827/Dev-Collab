import React, { useMemo, useRef, useState } from 'react';
import hljs from 'highlight.js';

const EXTENSION_LANGUAGE_MAP = {
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    json: 'json',
    html: 'xml',
    htm: 'xml',
    xml: 'xml',
    svg: 'xml',
    css: 'css',
    scss: 'scss',
    md: 'markdown',
    py: 'python',
    sh: 'bash',
    bash: 'bash',
    yml: 'yaml',
    yaml: 'yaml',
    sql: 'sql',
};

export function detectLanguage(filename) {
    const ext = String(filename || '').split('.').pop()?.toLowerCase();
    return EXTENSION_LANGUAGE_MAP[ext] || 'plaintext';
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function highlightCode(content, language) {
    const safe = String(content ?? '');
    if (!language || language === 'plaintext' || !hljs.getLanguage(language)) {
        return escapeHtml(safe);
    }
    try {
        return hljs.highlight(safe, { language, ignoreIllegals: true }).value;
    } catch {
        return escapeHtml(safe);
    }
}

const CodeEditor = ({ filename, value, onChange, onSave }) => {
    const textareaRef = useRef(null);
    const highlightRef = useRef(null);
    const gutterRef = useRef(null);
    const [copied, setCopied] = useState(false);

    const language = useMemo(() => detectLanguage(filename), [filename]);
    const highlightedHtml = useMemo(() => highlightCode(value, language), [value, language]);
    const lineCount = useMemo(() => Math.max(1, String(value ?? '').split('\n').length), [value]);

    const syncScroll = (e) => {
        const { scrollTop, scrollLeft } = e.target;
        if (highlightRef.current) {
            highlightRef.current.scrollTop = scrollTop;
            highlightRef.current.scrollLeft = scrollLeft;
        }
        if (gutterRef.current) {
            gutterRef.current.scrollTop = scrollTop;
        }
    };

    const handleKeyDown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            onSave?.();
            return;
        }

        if (e.key === 'Tab') {
            e.preventDefault();
            const el = e.target;
            const start = el.selectionStart;
            const end = el.selectionEnd;
            const next = value.substring(0, start) + '  ' + value.substring(end);
            onChange(next);
            requestAnimationFrame(() => {
                if (textareaRef.current) {
                    textareaRef.current.selectionStart = start + 2;
                    textareaRef.current.selectionEnd = start + 2;
                }
            });
        }
    };

    const handleCopy = () => {
        navigator.clipboard?.writeText(value ?? '').then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
    };

    return (
        <div className="flex flex-col flex-grow h-full min-h-0 bg-[#2e3440] text-slate-100">
            <div className="flex items-center justify-between px-3 py-1.5 bg-[#242933] border-b border-slate-700/70 text-xs text-slate-400 shrink-0">
                <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-200">{filename}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300 uppercase tracking-wide text-[10px]">
                        {language}
                    </span>
                    <span>{lineCount} lines</span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleCopy}
                        className="px-2 py-1 rounded hover:bg-slate-700 text-slate-300 cursor-pointer flex items-center gap-1"
                        title="Copy file contents"
                    >
                        <i className={copied ? 'ri-check-line text-emerald-400' : 'ri-file-copy-line'}></i>
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                </div>
            </div>

            <div className="relative flex flex-grow min-h-0 overflow-hidden font-mono text-[13px] leading-6">
                <div
                    ref={gutterRef}
                    aria-hidden="true"
                    className="w-12 shrink-0 select-none overflow-hidden bg-[#272c36] border-r border-slate-700/50 py-3 pr-2.5 text-right text-slate-500"
                >
                    {Array.from({ length: lineCount }, (_, i) => (
                        <div key={i}>{i + 1}</div>
                    ))}
                </div>

                <div className="relative flex-grow min-w-0 h-full overflow-hidden">
                    <pre
                        ref={highlightRef}
                        aria-hidden="true"
                        className="hljs absolute inset-0 m-0 p-3 overflow-hidden pointer-events-none whitespace-pre font-mono text-[13px] leading-6 bg-transparent"
                        dangerouslySetInnerHTML={{ __html: highlightedHtml + '\n' }}
                    />
                    <textarea
                        ref={textareaRef}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onScroll={syncScroll}
                        onKeyDown={handleKeyDown}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                        className="absolute inset-0 w-full h-full m-0 p-3 resize-none border-none outline-none bg-transparent text-transparent caret-white whitespace-pre overflow-auto font-mono text-[13px] leading-6 selection:bg-sky-500/35"
                    />
                </div>
            </div>
        </div>
    );
};

export default CodeEditor;
