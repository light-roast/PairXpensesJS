import { bogotaToday, selectedMonth, monthOffset, openMonth } from './month.js';
import { escapeHtml } from './html.js';
import { ApiService } from './api.js';
import { saveHomeCache as _saveHomeCache, loadHomeCache, clearHomeCache } from './cache.js';

import { isMobile, mobileLogout } from './mobile-session.js';

let state = {
    month: selectedMonth(),
    calendar: null,
    loaded: false,
    archive: null,
    users: [],
    userA: { id: 1, name: 'User A' },
    userB: { id: 2, name: 'User B' },
    percentageA: 50,
    savedPercentageA: null,
    splitSaving: false,
    splitRevision: 0,
    isOrderReversed: false,
    paymentsA: [],
    paymentsB: [],
    debtsA: [],
    debtsB: []
};

function saveHomeCache() {
    if (!state.calendar || state.archive) return;
    _saveHomeCache({
        month: state.month,
        calendar: state.calendar,
        users: state.users,
        userA: state.userA,
        userB: state.userB,
        paymentsA: state.paymentsA,
        paymentsB: state.paymentsB,
        debtsA: state.debtsA,
        debtsB: state.debtsB
    });
}

function hydrateFromCache(cache) {
    state.users = cache.users;
    state.userA = cache.userA;
    state.userB = cache.userB;
    state.paymentsA = cache.paymentsA || [];
    state.paymentsB = cache.paymentsB || [];
    state.debtsA = cache.debtsA || [];
    state.debtsB = cache.debtsB || [];
}

export function renderHomeFromCache() {
    const cache = loadHomeCache();
    if (cache?.month !== selectedMonth() || cache.calendar?.current !== bogotaToday().slice(0, 7)) return false;
    state.calendar = cache.calendar;
    hydrateFromCache(cache);
    return true;
}

export async function initHome() {
    state.loaded = false;
    const response = await ApiService.request('/months');
    if (!response?.ok) throw new Error('Could not load accounting months.');
    state.calendar = await response.json();
    state.month = selectedMonth();
    const closed = state.calendar.closed.find(item => item.month === state.month);
    if (!closed && (state.month < state.calendar.earliest || state.month > state.calendar.current)) {
        openMonth(state.calendar.current);
        return;
    }
    if (closed) {
        const detail = await ApiService.request('/months/' + state.month);
        if (!detail?.ok) throw new Error('Could not load closed month.');
        state.archive = await detail.json();
        state.percentageA = state.archive.report.percentageA ?? state.percentageA;
        for (const key of ['A', 'B']) {
            const user = state.archive.report['user' + key];
            state['user' + key] = user;
            for (const kind of ['payments', 'debts']) {
                state[kind + key] = state.archive.entries?.[kind]?.filter(item => item.userId === user.id) || [];
            }
        }
        return;
    }
    state.archive = null;
    const revision = state.splitRevision;
    const users = await ApiService.getUsers();
    if (users && users.length >= 2) {
        state.users = [...users].sort((a, b) => a.id - b.id);
        state.userA = state.users[0];
        state.userB = state.users[1];
    }

    await Promise.all([
        loadUserData(state.userA.id, 'A'),
        loadUserData(state.userB.id, 'B'),
        loadSavedSplit(revision)
    ]);
    state.loaded = true;
    saveHomeCache();
}

async function loadSavedSplit(revision) {
    try {
        const response = await ApiService.request('/pair-settings/split');
        if (!response?.ok) return;
        const split = response.status === 204 ? null : await response.json();
        const percentage = split?.userId === state.userA.id ? split.percentage
            : split?.userId === state.userB.id ? 100 - split.percentage : 50;
        if (state.splitSaving || state.splitRevision !== revision && state.savedPercentageA !== null) return;
        state.savedPercentageA = percentage;
        if (state.splitRevision === revision) state.percentageA = percentage;
    } catch (error) {
        console.error('Could not load the saved split', error);
    }
}

async function loadUserData(userId, userKey) {
    state[`payments${userKey}`] = await ApiService.getPaymentsByUser(userId);
    state[`debts${userKey}`] = await ApiService.getDebtsByUser(userId);
}

export function renderHome() {
    return `
        <nav>
            <h1>PairXpenses</h1>
            <label>Month / history
                <select id="monthSelector">${monthOptions()}</select>
            </label>
            ${state.archive ? '<strong>Closed month</strong>' : renderChargeControl()}
        </nav>
        
        <main>
            <div class="${state.isOrderReversed ? 'order-2' : 'order-1'}">
                ${renderUserColumn(state.userA, 'A')}
            </div>
            <div class="${state.isOrderReversed ? 'order-1' : 'order-2'}">
                ${renderUserColumn(state.userB, 'B')}
            </div>
        </main>
        
        <section class="actions-section">
            ${isMobile ? '<button id="mobileSignOut">Sign out of this phone</button>' : ''}
            <button id="generateReportBtn">Generate report</button>
            <button id="generateFullReportBtn">Full report (PDF)</button>
            ${!state.archive && state.month < state.calendar.current ? `<button id="closeMonth" ${state.loaded && state.savedPercentageA !== null ? '' : 'disabled'}>Close month</button>` : ''}
        </section>
        
        <!-- Edit Modal -->
        <div id="editModal" class="modal" style="display: none;">
            <div class="modal-content">
                <span class="close" onclick="closeModal()">&times;</span>
                <h2 id="modalTitle">Edit Item</h2>
                <form id="editForm">
                    <div class="form-group">
                        <label>Name:</label>
                        <input type="text" id="editName" required />
                    </div>
                    <div class="form-group">
                        <label>Value:</label>
                        <input type="number" id="editValue" min="0" required />
                    </div>
                    <div class="modal-actions">
                        <button type="submit" class="save-btn">Save Changes</button>
                        <button type="button" class="delete-modal-btn" id="deleteModalBtn">Delete</button>
                        <button type="button" class="cancel-btn" onclick="closeModal()">Cancel</button>
                    </div>
                </form>
            </div>
        </div>
        
        <!-- User Name Edit Modal -->
        <div id="editUserModal" class="modal" style="display: none;">
            <div class="modal-content">
                <span class="close" onclick="closeUserModal()">&times;</span>
                <h2>Edit User Name</h2>
                <form id="editUserForm">
                    <div class="form-group">
                        <label>User Name:</label>
                        <input type="text" id="editUserName" required />
                    </div>
                    <div class="modal-actions">
                        <button type="submit" class="save-btn">Save Changes</button>
                        <button type="button" class="cancel-btn" onclick="closeUserModal()">Cancel</button>
                    </div>
                </form>
            </div>
        </div>
    `;
}

function monthOptions() {
    const months = new Set(state.calendar.closed.map(item => item.month));
    for (let key = state.calendar.current; key >= state.calendar.earliest; key = monthOffset(key, -1)) months.add(key);
    return [...months].sort().reverse().map(key => {
        const closed = state.calendar.closed.some(item => item.month === key);
        return `<option value="${key}" ${key === state.month ? 'selected' : ''}>${key}${closed ? ' (closed)' : ''}</option>`;
    }).join('');
}

function renderChargeControl() {
    return `
        <div class="charge-control">
            <div class="percentage-control">
                <label>Split:</label>
                <input type="range" id="percentageSlider" min="0" max="100" value="${state.percentageA}" />
                <div class="mobile-percentage-controls">
                    <div class="mobile-percentage-input">
                        <label for="percentageAInput">${escapeHtml(state.userA.name)}</label>
                        <input type="number" id="percentageAInput" min="0" max="100" value="${state.percentageA}" />
                    </div>
                    <div class="mobile-percentage-input">
                        <label for="percentageBInput">${escapeHtml(state.userB.name)}</label>
                        <input type="number" id="percentageBInput" min="0" max="100" value="${100 - state.percentageA}" />
                    </div>
                </div>
            </div>
            <div class="percentage-display">
                <span>${escapeHtml(state.userA.name)}: <strong id="percentageADisplay">${state.percentageA}%</strong></span>
                <span>${escapeHtml(state.userB.name)}: <strong id="percentageBDisplay">${100 - state.percentageA}%</strong></span>
            </div>
            <div class="toggle-order">
                <button type="button" id="saveSplit" ${hasSplitChanges() ? '' : 'hidden'} ${state.splitSaving ? 'disabled' : ''}>Save split</button>
                <span id="splitStatus" role="status"></span>
                <label for="reverseOrderCheckbox">Reverse Order:</label>
                <label class="switch">
                    <input type="checkbox" id="reverseOrderCheckbox" ${state.isOrderReversed ? 'checked' : ''} />
                    <span class="slider"></span>
                </label>
            </div>
        </div>
    `;
}

function hasSplitChanges() {
    return state.savedPercentageA !== null && state.percentageA !== state.savedPercentageA;
}

function setPercentageA(value, skipInput) {
    const parsed = parseInt(value, 10);
    if (isNaN(parsed)) {
        return;
    }
    const nextValue = Math.min(100, Math.max(0, parsed));
    state.percentageA = nextValue;
    state.splitRevision++;
    const saveSplit = document.getElementById('saveSplit');
    saveSplit.hidden = !hasSplitChanges();
    if (!state.splitSaving) document.getElementById('splitStatus').textContent = '';

    const percentageADisplay = document.getElementById('percentageADisplay');
    const percentageBDisplay = document.getElementById('percentageBDisplay');
    const slider = document.getElementById('percentageSlider');
    const percentageAInput = document.getElementById('percentageAInput');
    const percentageBInput = document.getElementById('percentageBInput');

    if (percentageADisplay) {
        percentageADisplay.textContent = `${state.percentageA}%`;
    }

    if (percentageBDisplay) {
        percentageBDisplay.textContent = `${100 - state.percentageA}%`;
    }

    if (slider) {
        slider.value = String(state.percentageA);
    }

    // Skip the input being typed in so its value isn't clobbered mid-edit
    if (percentageAInput && skipInput !== 'a') {
        percentageAInput.value = String(state.percentageA);
    }

    if (percentageBInput && skipInput !== 'b') {
        percentageBInput.value = String(100 - state.percentageA);
    }
}

function renderUserColumn(user, userKey) {
    const payments = state[`payments${userKey}`] || [];
    const debts = state[`debts${userKey}`] || [];
    
    return `
        <div class="user-column">
            <div class="user-name">
                <h3 id="userName${userKey}">${escapeHtml(user.name)}</h3>
                <i ${state.archive ? 'hidden' : ''} class="bi bi-pencil-square edit-user-icon" data-userkey="${userKey}" style="cursor: pointer;"></i>
            </div>
            
            ${state.archive ? '' : `<form class="form-container" data-user="${userKey}">
                <h3>Add new entry:</h3>
                <select class="item-type-select">
                    <option value="payment">Payment</option>
                    <option value="debt">Debt</option>
                </select>
                
                <div>
                    <label>Name:</label>
                    <input type="text" class="item-name" required />
                </div>
                
                <div>
                    <label>Value:</label>
                    <input type="number" class="item-value" min="0" required />
                </div>
                
                <label>Entry date
                    <input type="date" class="entry-date" required min="${state.month}-01"
                        max="${new Date(Date.parse(monthOffset(state.month, 1) + '-01T12:00Z') - 86400000).toISOString().slice(0,10)}"
                        value="${state.month === bogotaToday().slice(0,7) ? bogotaToday() : state.month + '-01'}" />
                </label>
                <button type="submit">Create</button>
            </form>` }
            
            <div class="items-section">
                <h3 style="text-align: center; font-family: 'Expletus Sans', sans-serif;">Payments</h3>
                <div class="items-header">
                    <h4>Name</h4>
                    <h4>Value</h4>
                    <h4>Date</h4>
                </div>
                <div id="payments${userKey}">
                    ${payments.map(p => renderPaymentItem(p)).join('')}
                </div>
            </div>
            
            <div class="items-section">
                <h3 style="text-align: center; font-family: 'Expletus Sans', sans-serif;">Debts</h3>
                <div class="items-header">
                    <h4>Name</h4>
                    <h4>Value</h4>
                    <h4>Date</h4>
                </div>
                <div id="debts${userKey}">
                    ${debts.map(d => renderDebtItem(d)).join('')}
                </div>
            </div>
        </div>
    `;
}

function renderPaymentItem(payment) {
    const date = new Date(payment.createDate).toLocaleDateString('es-CO');
    const value = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(payment.value);
    
    return `
        <div class="item-row" data-kind="payment" data-id="${payment.id}" style="cursor: pointer;">
            <span>${escapeHtml(payment.name)}</span>
            <span>${value}</span>
            <span>${date}</span>
        </div>
    `;
}

function renderDebtItem(debt) {
    const date = new Date(debt.createDate).toLocaleDateString('es-CO');
    const value = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(debt.value);
    
    return `
        <div class="item-row" data-kind="debt" data-id="${debt.id}" style="cursor: pointer;">
            <span>${escapeHtml(debt.name)}</span>
            <span>${value}</span>
            <span>${date}</span>
        </div>
    `;
}

export function setupHomeHandlers() {
    document.getElementById('monthSelector').onchange = e => openMonth(e.target.value);
    if (!state.archive) document.querySelectorAll('.item-row[data-kind]').forEach(row => {
        row.addEventListener('click', () => {
            const kind = row.dataset.kind;
            const items = kind === 'payment'
                ? [...state.paymentsA, ...state.paymentsB]
                : [...state.debtsA, ...state.debtsB];
            const item = items.find(entry => entry.id === Number(row.dataset.id));
            if (item) window.openItemModal(kind, item.id, item.name, item.value, item.userId);
        });
    });
    document.getElementById('mobileSignOut')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try { await mobileLogout(); }
        catch {
            button.disabled = false;
            window.alert('Could not sign out. Check your connection and try again.');
        }
    });
    // Percentage controls
    const slider = document.getElementById('percentageSlider');
    if (slider) {
        slider.addEventListener('input', (e) => {
            setPercentageA(e.target.value);
        });
    }

    const percentageAInput = document.getElementById('percentageAInput');
    if (percentageAInput) {
        percentageAInput.addEventListener('input', (e) => {
            if (e.target.value === '') return; // let the user clear and retype
            setPercentageA(e.target.value, 'a');
        });
        percentageAInput.addEventListener('blur', (e) => {
            // Normalize on blur: restores state value if left empty/invalid
            e.target.value = String(state.percentageA);
        });
    }

    const percentageBInput = document.getElementById('percentageBInput');
    if (percentageBInput) {
        percentageBInput.addEventListener('input', (e) => {
            if (e.target.value === '') return; // let the user clear and retype
            const parsed = parseInt(e.target.value, 10);
            if (isNaN(parsed)) return;
            setPercentageA(100 - Math.min(100, Math.max(0, parsed)), 'b');
        });
        percentageBInput.addEventListener('blur', (e) => {
            // Normalize on blur: restores state value if left empty/invalid
            e.target.value = String(100 - state.percentageA);
        });
    }
    
    const saveSplit = document.getElementById('saveSplit');
    saveSplit?.addEventListener('click', async () => {
        const status = document.getElementById('splitStatus');
        if (state.splitSaving || !hasSplitChanges()) return;
        const percentage = state.percentageA;
        state.splitRevision++;
        state.splitSaving = true;
        saveSplit.disabled = true;
        status.textContent = 'Saving...';
        try {
            const response = await ApiService.request('/pair-settings/split', {
                method: 'PUT',
                body: JSON.stringify({ userId: state.userA.id, percentage })
            });
            if (response?.ok) state.savedPercentageA = percentage;
            status.textContent = response?.ok
                ? (hasSplitChanges() ? 'Previous split saved. Current edits are unsaved.' : 'Split saved.')
                : 'Could not save the split.';
        } catch {
            status.textContent = 'Could not confirm the saved split.';
        } finally {
            state.splitSaving = false;
            const currentButton = document.getElementById('saveSplit');
            if (currentButton) {
                currentButton.disabled = false;
                currentButton.hidden = !hasSplitChanges();
            }
            const currentStatus = document.getElementById('splitStatus');
            if (currentStatus) currentStatus.textContent = status.textContent;
        }
    });

    // Reverse order checkbox
    const checkbox = document.getElementById('reverseOrderCheckbox');
    checkbox?.addEventListener('change', (e) => {
        state.isOrderReversed = e.target.checked;
        renderApp();
    });
    
    // Form submissions
    document.querySelectorAll('.form-container').forEach(form => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const submitButton = form.querySelector('button[type="submit"]');
            
            // Prevent duplicate submissions
            if (submitButton.disabled) {
                return;
            }
            
            submitButton.disabled = true;
            submitButton.textContent = 'Creating...';
            
            try {
                const userKey = form.dataset.user;
                const itemType = form.querySelector('.item-type-select').value;
                const name = form.querySelector('.item-name').value;
                const value = parseInt(form.querySelector('.item-value').value);
                
                const userId = state[`user${userKey}`].id;
                
                const entry = { name, value, userId, createDate: form.querySelector('.entry-date').value + 'T12:00:00' };
                const saved = itemType === 'payment'
                    ? await ApiService.createPayment(entry)
                    : await ApiService.createDebt(entry);
                if (saved === null) {
                    window.alert('Could not confirm the save. Check the list before trying again.');
                    return;
                }
                
                await loadUserData(userId, userKey);
                form.reset();
                renderApp();
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = 'Create';
            }
        });
    });
    
    // Generate report button
    document.getElementById('generateReportBtn').addEventListener('click', async () => {
        const btn = document.getElementById('generateReportBtn');
        
        // Prevent duplicate submissions
        if (btn.disabled) {
            return;
        }
        
        btn.disabled = true;
        btn.innerHTML = '<i class="bi bi-arrow-repeat" style="animation: spin 1s linear infinite;"></i> Generating...';
        
        try {
            await generateReport();
        } finally {
            btn.disabled = false;
            btn.textContent = 'Generate report';
        }
    });

    // Full report (PDF) button
    document.getElementById('generateFullReportBtn').addEventListener('click', async () => {
        const btn = document.getElementById('generateFullReportBtn');
        if (btn.disabled) return;

        btn.disabled = true;
        btn.innerHTML = '<i class="bi bi-arrow-repeat" style="animation: spin 1s linear infinite;"></i> Building...';

        try {
            await generateFullReport();
        } finally {
            btn.disabled = false;
            btn.textContent = 'Full report (PDF)';
        }
    });

    document.getElementById('closeMonth')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            const month = state.month;
            const percentage = state.percentageA;
            const snapshot = await fetchSnapshot(month, percentage);
            const { settlement, userA, userB } = snapshot.report;
            let message = 'Neither of you owes a payment.';
            if (settlement) {
                const [from, to] = settlement.fromUserId === userA.id ? [userA, userB] : [userB, userA];
                const amount = new Intl.NumberFormat('es-CO').format(settlement.amount);
                message = `Confirm ${from.name} paid ${to.name} ${amount} COP.`;
            }
            if (!window.confirm(`${message} Close ${month} with the ${percentage}/${100 - percentage} split?`)) return;
            const response = await ApiService.request(`/months/${month}/close?percentageA=${percentage}`, {
                method: 'POST', headers: { 'If-Match': `"${snapshot.version}"` }
            });
            if (response?.status === 412) {
                window.alert('The entries or split changed. Review the updated month and confirm again.');
            } else if (!response?.ok) {
                throw new Error(await response?.text() || 'Could not confirm the change.');
            }
            clearHomeCache();
            window.location.reload();
        } catch (error) {
            window.alert(error.message);
        } finally {
            button.disabled = false;
        }
    });

    // Setup modal handlers
    const editForm = document.getElementById('editForm');
    if (editForm) {
        editForm.addEventListener('submit', window.handleEditFormSubmit);
    }
    
    const deleteModalBtn = document.getElementById('deleteModalBtn');
    if (deleteModalBtn) {
        deleteModalBtn.addEventListener('click', window.handleModalDelete);
    }
    
    // Close modal when clicking outside
    const modal = document.getElementById('editModal');
    if (modal) {
        modal.addEventListener('click', function(event) {
            if (event.target === modal) {
                window.closeModal();
            }
        });
    }
    
    // User name edit icons
    document.querySelectorAll('.edit-user-icon').forEach(icon => {
        icon.addEventListener('click', function() {
            const userKey = this.getAttribute('data-userkey');
            window.openUserModal(userKey);
        });
    });
    
    // Setup user modal handlers
    const editUserForm = document.getElementById('editUserForm');
    if (editUserForm) {
        editUserForm.addEventListener('submit', window.handleUserFormSubmit);
    }
    
    // Close user modal when clicking outside
    const userModal = document.getElementById('editUserModal');
    if (userModal) {
        userModal.addEventListener('click', function(event) {
            if (event.target === userModal) {
                window.closeUserModal();
            }
        });
    }
}

// Global functions for delete buttons
window.deletePayment = async function(paymentId) {
    await ApiService.deletePayment(paymentId);
    await loadUserData(state.userA.id, 'A');
    await loadUserData(state.userB.id, 'B');
    renderApp();
};

window.deleteDebt = async function(debtId) {
    await ApiService.deleteDebt(debtId);
    await loadUserData(state.userA.id, 'A');
    await loadUserData(state.userB.id, 'B');
    renderApp();
};

// User modal state
let userModalState = {
    userKey: null
};

window.openUserModal = function(userKey) {
    userModalState.userKey = userKey;
    
    const modal = document.getElementById('editUserModal');
    const nameInput = document.getElementById('editUserName');
    const currentName = state[`user${userKey}`].name;
    
    nameInput.value = currentName;
    modal.style.display = 'block';
};

window.closeUserModal = function() {
    const modal = document.getElementById('editUserModal');
    modal.style.display = 'none';
    userModalState.userKey = null;
};

window.handleUserFormSubmit = async function(e) {
    e.preventDefault();
    
    const newName = document.getElementById('editUserName').value;
    const userKey = userModalState.userKey;
    const currentName = state[`user${userKey}`].name;
    
    if (newName && newName !== currentName) {
        const userId = state[`user${userKey}`].id;
        await ApiService.updateUser(userId, newName);
        state[`user${userKey}`].name = newName;
        window.closeUserModal();
        window.renderApp();
    }
};

async function fetchSnapshot(month, percentage) {
    const response = await ApiService.request(`/months/${month}/snapshot?percentageA=${percentage}`);
    if (!response?.ok) throw new Error('Could not load the current settlement.');
    return response.json();
}

async function buildMonthlyReport() {
    let snapshot;
    try {
        snapshot = state.archive ?? await fetchSnapshot(state.month, state.percentageA);
    } catch {
        return null;
    }
    const { report: data, entries } = snapshot;
    if (!data.hasData) {
        return {
            data, entries,
            report: {
                report1: `No payments or debts were recorded for ${state.month}.`,
                report2: '',
                report3: '',
                report4: '',
                report5: '',
                finalReport: state.archive ? 'This empty month was settled and closed.' : 'There is nothing to report yet.'
            }
        };
    }

    const formatCurrency = (value) => new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        minimumFractionDigits: 0
    }).format(value);

    const a = data.userA;
    const b = data.userB;
    const pctA = data.percentageA;
    const pctB = 100 - pctA;
    const overspentByA = a.totalPayment > a.share;
    const overspentByB = b.totalPayment > b.share;

    let report = {
        report1: `Total pair expenses for ${state.month}: ${formatCurrency(data.totalExpense)}.\n`,
        report2: '',
        report3: '',
        report4: '',
        report5: '',
        finalReport: ''
    };

    if (overspentByA) {
        report.report2 = `${a.name} spent ${formatCurrency(a.totalPayment)} during the month. Which is more than their share (${pctA}% / ${formatCurrency(a.share)}).\n`;
        report.report3 = b.totalPayment !== 0
            ? `${b.name} spent ${formatCurrency(b.totalPayment)} during the month. Which is less than their share (${pctB}% / ${formatCurrency(b.share)}).\n`
            : `${b.name} did not register payments during the month and their share is ${pctB}% / ${formatCurrency(b.share)}.\n`;
        report.report4 = a.totalDebt !== 0
            ? `${a.name} accumulated a total of debts with ${b.name} amounting to ${formatCurrency(a.totalDebt)}`
            : `${a.name} does not have any debts with ${b.name}.`;
        report.report5 = b.totalDebt !== 0
            ? `${b.name} accumulated a total of debts with ${a.name} amounting to ${formatCurrency(b.totalDebt)}`
            : `${b.name} does not have any debts with ${a.name}.`;
    } else if (overspentByB) {
        report.report2 = `${b.name} spent ${formatCurrency(b.totalPayment)} during the month. Which is more than their share (${pctB}% / ${formatCurrency(b.share)}).\n`;
        report.report3 = a.totalPayment !== 0
            ? `${a.name} spent ${formatCurrency(a.totalPayment)} during the month. Which is less than their share (${pctA}% / ${formatCurrency(a.share)}).\n`
            : `${a.name} did not register payments during the month and their share is ${pctA}% / ${formatCurrency(a.share)}.\n`;
        report.report4 = b.totalDebt !== 0
            ? `${b.name} accumulated a total of debts with ${a.name} amounting to ${formatCurrency(b.totalDebt)}`
            : `${b.name} does not have any debts with ${a.name}.`;
        report.report5 = a.totalDebt !== 0
            ? `${a.name} accumulated a total of debts with ${b.name} amounting to ${formatCurrency(a.totalDebt)}`
            : `${a.name} does not have any debts with ${b.name}.`;
    } else {
        report.report3 = "All users spent accordingly to their shares";
        report.report4 = a.totalDebt !== 0
            ? `${a.name} accumulated a total of debts with ${b.name} amounting to ${formatCurrency(a.totalDebt)}`
            : `${a.name} does not have any debts with ${b.name}.`;
        report.report5 = b.totalDebt !== 0
            ? `${b.name} accumulated a total of debts with ${a.name} amounting to ${formatCurrency(b.totalDebt)}`
            : `${b.name} does not have any debts with ${a.name}.`;
    }

    if (!data.settlement) {
        report.finalReport = "Both users spent within their share and neither owes anything to the other.";
    } else {
        const fromName = data.settlement.fromUserId === a.id ? a.name : b.name;
        const toName = data.settlement.toUserId === a.id ? a.name : b.name;
        const amount = formatCurrency(data.settlement.amount);
        report.finalReport = state.archive ? `Settled: ${fromName} paid ${toName} ${amount}.`
            : (overspentByA || overspentByB)
            ? `${fromName} owes ${toName} ${amount} for the month's expenses.`
            : `${fromName} owes ${amount} to ${toName}`;
    }

    return { data, report, entries };
}

async function generateReport() {
    const result = await buildMonthlyReport();
    if (!result) {
        window.location.hash = '#no-report';
        return;
    }
    sessionStorage.setItem('report', JSON.stringify(result.report));
    window.location.hash = '#report';
}

async function generateFullReport() {
    const result = await buildMonthlyReport();
    if (!result) {
        window.location.hash = '#no-report';
        return;
    }
    sessionStorage.setItem('report', JSON.stringify(result.report));
    sessionStorage.setItem('fullReportData', JSON.stringify({
        month: state.month,
        userA: {
            id: result.data.userA.id,
            name: result.data.userA.name,
            payments: result.entries.payments.filter(item => item.userId === result.data.userA.id),
            debts: result.entries.debts.filter(item => item.userId === result.data.userA.id)
        },
        userB: {
            id: result.data.userB.id,
            name: result.data.userB.name,
            payments: result.entries.payments.filter(item => item.userId === result.data.userB.id),
            debts: result.entries.debts.filter(item => item.userId === result.data.userB.id)
        }
    }));
    window.location.hash = '#full-report';
}

// Modal state
let modalState = {
    type: null,
    id: null,
    userId: null
};

// Global modal functions
window.openItemModal = function(type, id, name, value, userId) {
    modalState = { type, id, userId };
    
    const modal = document.getElementById('editModal');
    const title = document.getElementById('modalTitle');
    const nameInput = document.getElementById('editName');
    const valueInput = document.getElementById('editValue');
    const deleteBtn = document.getElementById('deleteModalBtn');
    
    title.textContent = `Edit ${type.charAt(0).toUpperCase() + type.slice(1)}`;
    nameInput.value = name;
    valueInput.value = value;
    
    // Reset delete button to original state
    deleteBtn.dataset.confirming = 'false';
    deleteBtn.disabled = false;
    deleteBtn.textContent = 'Delete';
    
    modal.style.display = 'block';
};

window.closeModal = function() {
    const modal = document.getElementById('editModal');
    modal.style.display = 'none';
    modalState = { type: null, id: null, userId: null };
};

window.handleEditFormSubmit = async function(e) {
    e.preventDefault();
    
    const name = document.getElementById('editName').value;
    const value = parseInt(document.getElementById('editValue').value);
    
    const itemData = {
        name,
        value
    };
    
    const updated = modalState.type === 'payment'
        ? await ApiService.updatePayment(modalState.id, itemData)
        : await ApiService.updateDebt(modalState.id, itemData);
    if (!updated) {
        window.alert('Could not update this entry. Reload to check whether the month is still open.');
        return;
    }
    
    await loadUserData(state.userA.id, 'A');
    await loadUserData(state.userB.id, 'B');
    
    window.closeModal();
    window.renderApp();
};

window.handleModalDelete = async function() {
    const deleteBtn = document.getElementById('deleteModalBtn');
    
    // If already showing confirmation, don't do anything
    if (deleteBtn.dataset.confirming === 'true') {
        return;
    }
    
    // Mark as confirming and change button appearance
    deleteBtn.dataset.confirming = 'true';
    deleteBtn.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 8px; align-items: center;">
            <span style="font-size: 14px;">Are you sure?</span>
            <div style="display: flex; gap: 8px;">
                <button type="button" id="confirmYes" style="background-color: #ff4444; color: white; padding: 5px 15px; border: none; border-radius: 3px; cursor: pointer;">Yes</button>
                <button type="button" id="confirmNo" style="background-color: #666; color: white; padding: 5px 15px; border: none; border-radius: 3px; cursor: pointer;">No</button>
            </div>
        </div>
    `;
    
    // Handle Yes click
    document.getElementById('confirmYes').addEventListener('click', async function() {
        deleteBtn.disabled = true;
        deleteBtn.innerHTML = '<i class="bi bi-arrow-repeat" style="animation: spin 1s linear infinite;"></i> Deleting...';
        
        try {
            const deleted = modalState.type === 'payment'
                ? await ApiService.deletePayment(modalState.id)
                : await ApiService.deleteDebt(modalState.id);
            if (!deleted) {
                window.alert('Could not delete this entry. Reload to check whether the month is still open.');
                resetDeleteButton(deleteBtn);
                return;
            }
            
            await loadUserData(state.userA.id, 'A');
            await loadUserData(state.userB.id, 'B');
            
            window.closeModal();
            window.renderApp();
        } catch (error) {
            console.error('Delete error:', error);
            resetDeleteButton(deleteBtn);
        }
    });
    
    // Handle No click
    document.getElementById('confirmNo').addEventListener('click', function() {
        window.closeModal();
    });
};

function resetDeleteButton(deleteBtn) {
    deleteBtn.dataset.confirming = 'false';
    deleteBtn.disabled = false;
    deleteBtn.textContent = 'Delete';
}

// Make renderApp available globally
window.renderApp = function() {
    saveHomeCache();
    const app = document.getElementById('app');
    app.innerHTML = renderHome();
    setupHomeHandlers();
};
