import React, { useState, useContext } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from '../config/axios';
import { UserContext } from '../context/user.context';

const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');

    const { setUser } = useContext(UserContext);
    const navigate = useNavigate();

    function submitHandler(e) {
        e.preventDefault();
        setError('');

        axios
            .post('/users/login', {
                email,
                password,
            })
            .then((res) => {
                localStorage.setItem('token', res.data.token);
                setUser(res.data.user);
                navigate('/');
            })
            .catch((err) => {
                const data = err.response?.data;
                const msg =
                    typeof data === 'string'
                        ? data
                        : data?.errors || data?.error || 'Login failed. Please check your credentials.';
                setError(Array.isArray(msg) ? msg.map((i) => i.msg).join(', ') : msg);
            });
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
            <div className="bg-slate-900 border border-slate-800 p-8 rounded-xl shadow-2xl w-full max-w-md">
                <div className="flex items-center gap-3 mb-6">
                    <div className="w-9 h-9 rounded-lg bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-400">
                        <i className="ri-code-s-slash-line text-xl"></i>
                    </div>
                    <div>
                        <h2 className="text-xl font-semibold text-white">Dev Collab</h2>
                        <p className="text-xs text-slate-400">Sign in to your collaborative studio</p>
                    </div>
                </div>
                <form onSubmit={submitHandler}>
                    <div className="mb-4">
                        <label className="block text-xs font-medium text-slate-300 mb-1.5" htmlFor="email">
                            Email
                        </label>
                        <input
                            onChange={(e) => setEmail(e.target.value)}
                            value={email}
                            type="email"
                            id="email"
                            className="w-full px-3 py-2.5 text-sm rounded-md bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                            placeholder="you@example.com"
                            required
                        />
                    </div>
                    <div className="mb-5">
                        <label className="block text-xs font-medium text-slate-300 mb-1.5" htmlFor="password">
                            Password
                        </label>
                        <input
                            onChange={(e) => setPassword(e.target.value)}
                            value={password}
                            type="password"
                            id="password"
                            className="w-full px-3 py-2.5 text-sm rounded-md bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                            placeholder="Enter your password"
                            required
                        />
                    </div>
                    {error && <p className="text-rose-400 text-xs mb-4">{error}</p>}
                    <button
                        type="submit"
                        className="w-full py-2.5 text-sm font-medium rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer transition-colors"
                    >
                        Sign in
                    </button>
                </form>
                <p className="text-slate-400 text-xs mt-5 text-center">
                    Don&apos;t have an account?{' '}
                    <Link to="/register" className="text-sky-400 hover:underline">
                        Create one
                    </Link>
                </p>
            </div>
        </div>
    );
};

export default Login;
