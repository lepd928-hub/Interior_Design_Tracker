// Replaces Transactions/transactions_back.php
import { Router } from 'express';
import { one, query, accessCondition } from '../db.js';
import { HttpError, isDate, toId, toMoney } from '../validate.js';

const router = Router();

const TYPES = ['Income_Payment', 'Expense_Contractor', 'Expense_Furnishing'];

// GET /api/transactions
router.get('/', async (req, res) => {
  const me = [req.accountId];

  const [projects, transactions, totals] = await Promise.all([
    // Projects you can log a transaction against (dropdown)
    query(
      `SELECT p."Project_ID", p."LocationAddress"
       FROM project p
       LEFT JOIN client c ON p."Client_ID" = c."Client_ID"
       WHERE ${accessCondition()}
         AND p."ProjectStatus" IN ('Planning', 'In Progress', 'Approved')
       ORDER BY p."Project_ID"`,
      me,
    ),
    query(
      `SELECT fl.*, p."LocationAddress",
              c."Account_ID" AS "ClientAccount",
COALESCE(NULLIF(trim(concat(u_client."FirstName", ' ', u_client."LastName")), ''), u_client."Email") AS "ClientName",
COALESCE(NULLIF(trim(concat(u_party."FirstName", ' ', u_party."LastName")), ''), u_party."Email") AS "PartyName"
       FROM financialledger fl
       JOIN project p ON fl."Project_ID" = p."Project_ID"
       JOIN useraccount u_party ON fl."Party_ID" = u_party."Account_ID"
       LEFT JOIN client c ON p."Client_ID" = c."Client_ID"
       LEFT JOIN useraccount u_client ON c."Account_ID" = u_client."Account_ID"
       WHERE ${accessCondition()}
       ORDER BY fl."Transaction_ID" DESC`,
      me,
    ),
    one(
      `SELECT
         COALESCE(SUM(fl."Amount") FILTER (WHERE fl."TransactionType" = 'Income_Payment'), 0) AS "totalPayments",
         COALESCE(SUM(fl."Amount") FILTER (WHERE fl."TransactionType" IN ('Expense_Contractor', 'Expense_Furnishing')), 0) AS "totalExpenses"
       FROM financialledger fl
       JOIN project p ON fl."Project_ID" = p."Project_ID"
       LEFT JOIN client c ON p."Client_ID" = c."Client_ID"
       WHERE fl."ApprovalStatus" = 'Approved' AND ${accessCondition()}`,
      me,
    ),
  ]);

  res.json({
    projects,
    transactions,
    totals: {
      totalPayments: totals.totalPayments,
      totalExpenses: totals.totalExpenses,
      balance: totals.totalPayments - totals.totalExpenses,
    },
  });
});

// POST /api/transactions  { projectId, transactionType, amount, transactionDate }
router.post('/', async (req, res) => {
  const projectId = toId(req.body.projectId);
  const type = req.body.transactionType;
  const amount = toMoney(req.body.amount);
  const date = req.body.transactionDate;

  if (!projectId || !TYPES.includes(type) || amount === null || !isDate(date)) {
    throw new HttpError(400, 'Please pick a project, type, amount and date.');
  }

  // You can only log transactions on projects you are part of
  const allowed = await one(
    `SELECT p."Project_ID"
     FROM project p
     LEFT JOIN client c ON p."Client_ID" = c."Client_ID"
     WHERE p."Project_ID" = $2 AND ${accessCondition()}`,
    [req.accountId, projectId],
  );
  if (!allowed) throw new HttpError(403, 'You are not part of that project.');

  const transaction = await one(
    `INSERT INTO financialledger ("Project_ID", "Party_ID", "TransactionType", "Amount", "TransactionDate", "ApprovalStatus")
     VALUES ($1, $2, $3, $4, $5, 'Pending')
     RETURNING "Transaction_ID"`,
    [projectId, req.accountId, type, amount, date],
  );
  res.status(201).json({ transaction });
});

// PATCH /api/transactions/:id/status  { status: 'Approved' | 'Rejected' }  (only the project's client)
router.patch('/:id/status', async (req, res) => {
  const transactionId = toId(req.params.id);
  const status = req.body.status;
  if (!transactionId || !['Approved', 'Rejected'].includes(status)) {
    throw new HttpError(400, 'Invalid status.');
  }

  const updated = await query(
    `UPDATE financialledger fl
     SET "ApprovalStatus" = $1
     FROM project p
     JOIN client c ON p."Client_ID" = c."Client_ID"
     WHERE fl."Transaction_ID" = $2
       AND fl."Project_ID" = p."Project_ID"
       AND c."Account_ID" = $3
       AND fl."ApprovalStatus" = 'Pending'
     RETURNING fl."Transaction_ID"`,
    [status, transactionId, req.accountId],
  );
  if (updated.length === 0) {
    throw new HttpError(403, 'Only the client can approve or reject a pending transaction.');
  }
  res.json({ ok: true });
});

// DELETE /api/transactions/:id
router.delete('/:id', async (req, res) => {
  const transactionId = toId(req.params.id);

  const allowed = transactionId && (await one(
    `SELECT fl."Transaction_ID"
     FROM financialledger fl
     JOIN project p ON fl."Project_ID" = p."Project_ID"
     LEFT JOIN client c ON p."Client_ID" = c."Client_ID"
     WHERE fl."Transaction_ID" = $2 AND ${accessCondition()}`,
    [req.accountId, transactionId],
  ));
  if (!allowed) throw new HttpError(404, 'Transaction not found.');

  await query(`DELETE FROM financialledger WHERE "Transaction_ID" = $1`, [transactionId]);
  res.json({ ok: true });
});

export default router;
