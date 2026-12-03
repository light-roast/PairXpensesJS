import { refreshDefaultMonth } from './month.js';
import { renderLogin, setupLoginHandlers } from './login.js';
import { renderHome, setupHomeHandlers, initHome, renderHomeFromCache } from './home.js';
import { renderReport, renderNoReport, renderFullReport, saveReportPdf } from './report.js';

import { currentToken, isMobile, renewSession } from './mobile-session.js';
import { ApiService } from './api.js';

// Router
class Router {
    constructor() {
        this.routes = {
            '': this.handleLogin.bind(this),
            'home': this.handleHome.bind(this),
            'report': this.handleReport.bind(this),
            'full-report': this.handleFullReport.bind(this),
            'no-report': this.handleNoReport.bind(this)
        };
        
        window.addEventListener('hashchange', () => this.route());
        this.route();
    }
    
    route() {
        const hash = window.location.hash.slice(1);
        const handler = this.routes[hash] || this.routes[''];
        handler();
    }
    
    isAuthenticated() {
        return Boolean(currentToken());
    }
    
    async handleLogin() {
        if (this.isAuthenticated()) {
            window.location.hash = '#home';
            return;
        }
        
        const app = document.getElementById('app');
        app.innerHTML = renderLogin();
        setupLoginHandlers();
    }
    
    async handleHome() {
        if (!this.isAuthenticated()) {
            window.location.hash = '';
            return;
        }

        const app = document.getElementById('app');
        const hadCache = renderHomeFromCache();

        if (hadCache) {
            app.innerHTML = renderHome();
            setupHomeHandlers();

            try {
                await initHome();
                if (window.location.hash === '#home') window.renderApp();
            } catch (_) {
                // network failure: keep cached view. 401 path handled by ApiService.
            }
            return;
        }

        app.innerHTML = '<div class="loading">Loading...</div>';
        try {
            await initHome();
            if (window.location.hash !== '#home') return;
            app.innerHTML = renderHome();
            setupHomeHandlers();
        } catch {
            app.innerHTML = '<p>Could not load this month.</p><button id="retryHome">Retry</button>';
            document.getElementById('retryHome').onclick = () => this.handleHome();
        }
    }
    
    handleReport() {
        if (!this.isAuthenticated()) {
            window.location.hash = '';
            return;
        }
        
        const app = document.getElementById('app');
        app.innerHTML = renderReport();
    }
    
    handleNoReport() {
        if (!this.isAuthenticated()) {
            window.location.hash = '';
            return;
        }

        const app = document.getElementById('app');
        app.innerHTML = renderNoReport();
    }

    handleFullReport() {
        if (!this.isAuthenticated()) {
            window.location.hash = '';
            return;
        }

        const app = document.getElementById('app');
        app.innerHTML = renderFullReport();
        document.getElementById('saveReportPdf')?.addEventListener('click', saveReportPdf);
    }
}

// Initialize app
async function startApp() {
    if (isMobile) {
        try {
            await renewSession();
        } catch {
            const app = document.getElementById('app');
            app.innerHTML = '<p>Could not connect to your session.</p><button id="retrySession">Retry</button>';
            document.getElementById('retrySession').onclick = startApp;
            return;
        }
        document.addEventListener('visibilitychange', async () => {
            if (document.hidden || !currentToken() || !ApiService.isTokenExpired(currentToken())) return;
            try {
                if (!await renewSession()) window.location.replace('/');
            } catch {
                // The next authenticated request can retry when connectivity returns.
            }
        });
    }
    document.addEventListener('visibilitychange', refreshDefaultMonth);
    window.addEventListener('pageshow', refreshDefaultMonth);
    new Router();
}
document.addEventListener('DOMContentLoaded', startApp);
