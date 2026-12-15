import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import TopBar from '../components/TopBar.jsx';
import Modal, { useAsyncAction } from '../components/Modal.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { peso } from '../utils/format.js';

const STATUS_BADGE = {
  Pending: <span className="badge bg-warning text-dark">Pending</span>,
  Approved: <span className="badge bg-success">Approved</span>,
};

export default function Transactions() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api('/transactions'));
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function runAction(fn) {
    setActionError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setActionError(err.message);
    }
  }

  function deleteTransaction(id) {
    if (!window.confirm('Delete this transaction?')) return;
    runAction(() => api(`/transactions/${id}`, { method: 'DELETE' }));
  }

  function updateStatus(id, status) {
    runAction(() => api(`/transactions/${id}/status`, { method: 'PATCH', body: { status } }));
  }

  return (
    <>
      <TopBar title="Financial Transactions" />

      <Modal open={showAdd} onClose={() => setShowAdd(false)} width={500}>
        <AddTransactionForm
          projects={data?.projects ?? []}
          onCancel={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            load();
          }}
        />
      </Modal>

      <hr />
      <div className="mb-4">
        <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
          Add Transaction
        </button>
      </div>

      {loadError && <div className="alert alert-danger">{loadError}</div>}
      {actionError && (
        <div className="alert alert-danger alert-dismissible">
          {actionError}
          <button type="button" className="btn-close" onClick={() => setActionError('')} />
        </div>
      )}

      <div className="card shadow-sm p-3">
        <h4 className="mb-3">Transaction Records</h4>
        <div className="table-responsive">
          <table className="table table-hover table-bordered align-middle">
            <thead>
              <tr>
                <th>Project</th>
                <th>Contact</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!data && !loadError && (
                <tr>
                  <td colSpan={7} className="text-center text-muted py-3">
                    Loading...
                  </td>
                </tr>
              )}
              {data && data.transactions.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-muted py-3">
                    No financial transactions found.
                  </td>
                </tr>
              )}
              {data?.transactions.map((row) => (
                <TransactionRow
                  key={row.Transaction_ID}
                  row={row}
                  isClientOfProject={row.ClientAccount === user?.Account_ID}
                  onUpdateStatus={updateStatus}
                  onDelete={deleteTransaction}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function TransactionRow({ row, isClientOfProject, onUpdateStatus, onDelete }) {
  const [newStatus, setNewStatus] = useState('Approved');
  const isPending = row.ApprovalStatus === 'Pending';

  return (
    <tr>
      <td>
        Project #{row.Project_ID}
        <br />
        <small className="text-muted">{row.LocationAddress}</small>
      </td>
      <td>{row.PartyName}</td>
      <td>
        <span className="badge bg-light text-dark">{row.TransactionType}</span>
      </td>
      <td>{peso(row.Amount)}</td>
      <td>{row.TransactionDate}</td>
      <td>{STATUS_BADGE[row.ApprovalStatus] ?? <span className="badge bg-danger">Rejected</span>}</td>
      <td>
        {isPending && isClientOfProject && (
          <form
            className="mb-2"
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateStatus(row.Transaction_ID, newStatus);
            }}
          >
            <select
              className="form-select form-select-sm mb-2"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
            >
              <option value="Approved">Approve</option>
              <option value="Rejected">Reject</option>
            </select>
            <button className="btn btn-warning btn-sm w-100" type="submit">
              Update Status
            </button>
          </form>
        )}
        {isPending && !isClientOfProject && (
          <span className="text-muted d-block mb-2 text-center" style={{ fontSize: '0.85rem' }}>
            Awaiting Client Review
          </span>
        )}
        <button className="btn btn-danger btn-sm w-100" type="button" onClick={() => onDelete(row.Transaction_ID)}>
          Delete
        </button>
      </td>
    </tr>
  );
}

function AddTransactionForm({ projects, onCancel, onSaved }) {
  const { busy, error, run } = useAsyncAction();
  const [form, setForm] = useState({
    projectId: '',
    transactionType: 'Income_Payment',
    amount: '',
    transactionDate: '',
  });
  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    const ok = await run(() => api('/transactions', { method: 'POST', body: form }));
    if (ok) onSaved();
  }

  return (
    <>
      <h3 className="mb-1">Add Financial Transaction</h3>
      <p className="text-muted mb-4">Enter the transaction details below.</p>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="mb-3">
          <label className="form-label fw-semibold">Project</label>
          <select className="form-select" value={form.projectId} onChange={update('projectId')} required>
            <option value="" disabled>
              Pick a project
            </option>
            {projects.map((project) => (
              <option key={project.Project_ID} value={project.Project_ID}>
                Project #{project.Project_ID} — {project.LocationAddress}
              </option>
            ))}
          </select>
        </div>
        <div className="mb-3">
          <label className="form-label fw-semibold">Transaction Type</label>
          <select className="form-select" value={form.transactionType} onChange={update('transactionType')}>
            <option value="Income_Payment">Income Payment</option>
            <option value="Expense_Contractor">Expense - Contractor</option>
            <option value="Expense_Furnishing">Expense - Furnishing</option>
          </select>
        </div>
        <div className="row">
          <div className="col-md-6 mb-3">
            <label className="form-label fw-semibold">Amount (₱)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              className="form-control"
              placeholder="0.00"
              value={form.amount}
              onChange={update('amount')}
              required
            />
          </div>
          <div className="col-md-6 mb-3">
            <label className="form-label fw-semibold">Transaction Date</label>
            <input
              type="date"
              className="form-control"
              value={form.transactionDate}
              onChange={update('transactionDate')}
              required
            />
          </div>
        </div>
        <hr />
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-outline-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving...' : 'Save Transaction'}
          </button>
        </div>
      </form>
    </>
  );
}
