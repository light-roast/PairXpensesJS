import { clearHomeCache } from './cache.js';

const bridge = window.PairXpensesSession;
export const isMobile = Boolean(bridge);
let accessToken = '';
let renewal;
let sequence = 0;
const pending = new Map();

if (bridge) {
    bridge.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        const call = pending.get(message.id);
        if (!call) return;
        pending.delete(message.id);
        if (message.error) call.reject(new Error(message.error));
        else call.resolve(message.accessToken);
    };
}

function callNative(method, fields = {}) {
    return new Promise((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, { resolve, reject });
        try { bridge.postMessage(JSON.stringify({ method, id, ...fields })); }
        catch (error) { pending.delete(id); reject(error); }
    });
}

function clearPrivateViews() {
    clearHomeCache();
    sessionStorage.removeItem('report');
    sessionStorage.removeItem('fullReportData');
}

export function currentToken() {
    return isMobile ? accessToken : localStorage.getItem('token');
}

export async function mobileLogin(username, password) {
    accessToken = await callNative('login', { username, password });
    if (accessToken) clearPrivateViews();
    return Boolean(accessToken);
}

export function renewSession() {
    if (!renewal) {
        renewal = callNative('refresh').then(token => {
            accessToken = token;
            if (!token) clearPrivateViews();
            return token;
        }).finally(() => { renewal = undefined; });
    }
    return renewal;
}

export async function mobileLogout() {
    await callNative('logout');
    accessToken = '';
    clearPrivateViews();
    window.location.replace('/');
}
