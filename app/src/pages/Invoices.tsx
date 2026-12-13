import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBusiness } from '../business/BusinessContext';
import type { Customer, Invoice } from '../db/types';
import { listInvoices, listTrashedInvoices, setBoardUpCancelled, setBoardUpInvoiced, setInvoiceCompleted } from '../data/drafts';
import { listCustomers } from '../data/customers';
import { listBusinessMembers } from '../data/team';
import { deleteInvoiceDeep, isOverdue, moveToTrash, restoreFromTrash } from '../data/invoices';
import { paymentStatusOf } from '../db/types';
import { centsToDollars } from '../lib/money';
import { emailStatusByInvoice, emailStatusLabel } from '../data/email';
import type { InvoiceEmail } from '../db/types';
import { Alert, BackButton, Button, EmptyState, Modal, SetupRequired, TextField } from '../components/ui';
import {
  asBoardUpDetails,
  boardUpCancelMinutes,
  boardUpResponseMinutes,
  buildBoardUpCsv,
  effectiveOpeningCounts,
  estimateBoardUp,
  formatBoardUpDateTime,
  wazeUrl,
  type BoardUpDetails,
} from '../lib/boardup';
import { boardUpPhotoUrl, removeBoardUpPhoto } from '../data/attachments';
import { readCallTimeFromScreenshot } from '../lib/callScreenshotOcr';

/** Dan, Dec 13 History status dropdown (board-up jobs only). */
type BoardUpStatusFilter = 'all' | 'open' | 'done' | 'invoiced' | 'cancelled' | 'emergency';

function matchesBoardUpStatus(d: Invoice, details: BoardUpDetails, status: BoardUpStatusFilter): boolean {
  switch (status) {
    case 'open':
      return !d.completed && !details.cancelledAt;
    case 'done':
      return !!d.completed;
    case 'invoiced':
      return details.invoiced;
    case 'cancelled':
      return !!details.cancelledAt;
    case 'emergency':
      return details.urgency.startsWith('Emergency');
    default:
      return true;
  }
}

/** Today in local time as YYYY-MM-DD, for the TODAY badge / OCR date anchor. */
function localToday(): string {
  const t = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

/** ISO timestamp -> `datetime-local` value in local time ('' when invalid). */
function isoToLocalInput(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function Invoices() {
  const { activeBusiness, notConfigured, isOwner, loading: businessesLoading } = useBusiness();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [filter, setFilter] = useState<'all' | 'draft' | 'issued' | 'void' | 'trash'>('all');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [customers, setCustomers] = useState<Record<string, Customer>>({});
  const [creatorEmails, setCreatorEmails] = useState<Record<string, string>>({});
  const [emailByInvoice, setEmailByInvoice] = useState<Record<string, InvoiceEmail>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Delete uses an in-app Modal, never window.confirm/alert: the native
  // browser dialog needs a second press, blocks automation, and pauses
  // between every delete. One in-app confirm, then the delete runs.
  // Trash (migration 0033): Delete moves an invoice to Trash — nothing is
  // removed, and Restore brings it back. Only Delete permanently, from
  // the Trash, removes it for good (deleteInvoiceDeep).
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [permanentTarget, setPermanentTarget] = useState<Invoice | null>(null);
  const [permanentDeleting, setPermanentDeleting] = useState(false);
  // Bulk delete: owner picks invoices, one confirm deletes them all in one
  // go — no per-invoice dialog, no pause between each one.
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [bulkTarget, setBulkTarget] = useState<Invoice[] | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  // Dan, Dec 13 History upgrades (board-up context only): status dropdown,
  // lazily-loaded call-picture thumbnails, and per-job OCR status lines.
  const [boardUpStatus, setBoardUpStatus] = useState<BoardUpStatusFilter>('all');
  const [callPhotoUrls, setCallPhotoUrls] = useState<Record<string, string>>({});
  const [callPhotoErrors, setCallPhotoErrors] = useState<Record<string, string>>({});
  const [callOcrBusyId, setCallOcrBusyId] = useState<string | null>(null);
  const [callOcrMessages, setCallOcrMessages] = useState<Record<string, string>>({});

  const load = async () => {
    if (!activeBusiness) return;
    setLoading(true);
    try {
      const [inv, c] = await Promise.all([
        filter === 'trash'
          ? listTrashedInvoices(activeBusiness.id)
          : listInvoices(activeBusiness.id, filter === 'all' ? undefined : filter),
        listCustomers(activeBusiness.id),
      ]);
      setInvoices(inv);
      setCustomers(Object.fromEntries(c.map((x) => [x.id, x])));
      emailStatusByInvoice(inv.map((i) => i.id)).then(setEmailByInvoice).catch(() => setEmailByInvoice({}));
      // Owners see who created each invoice.
      if (isOwner) {
        try {
          const members = await listBusinessMembers(activeBusiness.id);
          const byId: Record<string, string> = {};
          for (const m of members) byId[m.user_id] = m.email;
          setCreatorEmails(byId);
        } catch {
          setCreatorEmails({});
        }
      } else {
        setCreatorEmails({});
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBusiness?.id, filter]);

  // ALL hooks must run before any early return, or React throws
  // "Rendered more hooks than during the previous render" (#310) on a
  // cold load: render 1 returns early while loading, render 2 reaches
  // the hook. This useMemo used to sit after the returns below.
  const isBoardUp = activeBusiness?.default_template === 'boardup';

  /** Live counters for the board-up job board (Dan's header stats). */
  const boardUpStats = useMemo(() => {
    if (!isBoardUp) return null;
    let jobs = 0;
    let emergency = 0;
    let sheets = 0;
    for (const inv of invoices) {
      if (inv.template !== 'boardup') continue;
      jobs++;
      const d = asBoardUpDetails(inv.boardup_details);
      if (d.urgency.startsWith('Emergency')) emergency++;
      const counts = effectiveOpeningCounts(d);
      sheets += estimateBoardUp(counts.windows, counts.doors, counts.sliders, counts.garageDoors, counts.acUnits).sheets;
    }
    return { jobs, emergency, sheets };
  }, [invoices, isBoardUp]);

  if (notConfigured) return <SetupRequired what="Invoices" />;
  if (businessesLoading) return <p>Loading…</p>;
  if (!activeBusiness) return <EmptyState title="No business selected" body="Create a business first." />;

  // Owner-only, any status. Delete moves to Trash (recoverable) — it does
  // NOT permanently remove anything. Permanent delete lives in the Trash.
  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await moveToTrash(deleteTarget.id);
      setSelected((s) => {
        const next = { ...s };
        delete next[deleteTarget.id];
        return next;
      });
      setDeleteTarget(null);
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Move to Trash failed.');
    } finally {
      setDeleting(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (!bulkTarget || bulkTarget.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setBulkError(null);
    const failed: string[] = [];
    // In the Trash, bulk delete is permanent; everywhere else it moves to Trash.
    const action = filter === 'trash' ? deleteInvoiceDeep : moveToTrash;
    for (const inv of bulkTarget) {
      try {
        await action(inv.id);
      } catch (e) {
        failed.push(`#${inv.invoice_number ?? inv.draft_key}: ${e instanceof Error ? e.message : 'Delete failed.'}`);
      }
    }
    setSelected({});
    setBulkTarget(null);
    setBulkDeleting(false);
    if (failed.length > 0) setBulkError(`${failed.length} could not be deleted — ${failed.join('; ')}`);
    await load();
  };

  /** Permanent delete, Trash only. Cannot be undone. */
  const confirmPermanentDelete = async () => {
    if (!permanentTarget || permanentDeleting) return;
    setPermanentDeleting(true);
    setDeleteError(null);
    try {
      await deleteInvoiceDeep(permanentTarget.id);
      setSelected((s) => {
        const next = { ...s };
        delete next[permanentTarget.id];
        return next;
      });
      setPermanentTarget(null);
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setPermanentDeleting(false);
    }
  };

  const restoreOne = async (inv: Invoice) => {
    setDeleteError(null);
    try {
      await restoreFromTrash(inv.id);
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Restore failed.');
    }
  };

  const restoreSelected = async () => {
    const ids = visible.filter((d) => selected[d.id]);
    if (ids.length === 0) return;
    setDeleteError(null);
    try {
      for (const inv of ids) await restoreFromTrash(inv.id);
      setSelected({});
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Restore failed.');
    }
  };

  const toggleDone = async (d: Invoice) => {
    try {
      await setInvoiceCompleted(d.id, !d.completed);
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Update failed.');
    }
  };

  /** Dan, Oct 26: "Mark invoiced" flips to a green Invoiced badge, saved with the job. */
  const toggleInvoiced = async (d: Invoice) => {
    try {
      const details = asBoardUpDetails(d.boardup_details);
      await setBoardUpInvoiced(d.id, { ...details, invoiced: !details.invoiced });
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Update failed.');
    }
  };

  /** Dan, Nov 7: "Cancel job" stamps the cancellation time, saved with the job;
   * tapping again clears it (undo). Minutes from job start are computed at display. */
  const toggleCancelled = async (d: Invoice) => {
    try {
      const details = asBoardUpDetails(d.boardup_details);
      if (details.cancelledAt) {
        // Dan, Dec 13: undo cancel clears the stamp AND the cancellation
        // screenshot (storage file deleted, best-effort), mirroring the form.
        const screenshotPath = details.cancellationPhoto;
        await setBoardUpCancelled(d.id, { ...details, cancelledAt: '', cancellationPhoto: '' });
        if (screenshotPath) void removeBoardUpPhoto(screenshotPath).catch(() => undefined);
      } else {
        await setBoardUpCancelled(d.id, { ...details, cancelledAt: new Date().toISOString() });
      }
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Update failed.');
    }
  };

  /**
   * Dan, Dec 13: cancelled time is editable from History; minutes from
   * start recalculate from the new stamp. Optimistic local update (no
   * reload) so the datetime input keeps focus while it is being edited;
   * a failed save reloads the stored value.
   */
  const updateCancelledTime = async (d: Invoice, details: BoardUpDetails, value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return;
    const next = { ...details, cancelledAt: date.toISOString() };
    setInvoices((prev) => prev.map((inv) => (inv.id === d.id ? { ...inv, boardup_details: next } : inv)));
    try {
      await setBoardUpCancelled(d.id, next);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Update failed.');
      await load();
    }
  };

  /** Signed URL for the call picture, fetched only when its dropdown opens. */
  const loadCallPhotoUrl = async (d: Invoice, details: BoardUpDetails) => {
    if (!details.callPhoto) return;
    try {
      const url = await boardUpPhotoUrl(details.callPhoto);
      setCallPhotoUrls((prev) => ({ ...prev, [d.id]: url }));
      setCallPhotoErrors((prev) => {
        const next = { ...prev };
        delete next[d.id];
        return next;
      });
    } catch {
      setCallPhotoErrors((prev) => ({ ...prev, [d.id]: 'Could not load the call picture.' }));
    }
  };

  /**
   * Dan, Dec 13: History one-tap fill — read the call time out of the stored
   * screenshot. A successful read also sets the job time and marks the job
   * date touched (the job DATE itself is the editor's invoice_date, which
   * this page cannot change, so a differing read date is noted inline).
   * Persisted as a whole boardup_details blob via setBoardUpCancelled,
   * the existing whole-blob update for this page.
   */
  const readCallTime = async (d: Invoice, details: BoardUpDetails) => {
    if (!details.callPhoto || callOcrBusyId) return;
    setCallOcrBusyId(d.id);
    setCallOcrMessages((prev) => ({ ...prev, [d.id]: 'Reading the time from the screenshot…' }));
    try {
      const url = await boardUpPhotoUrl(details.callPhoto);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const anchor = /^\d{4}-\d{2}-\d{2}$/.test((d.invoice_date ?? '').trim())
        ? (d.invoice_date ?? '').trim()
        : localToday();
      const value = await readCallTimeFromScreenshot(await res.blob(), anchor);
      if (!value) {
        setCallOcrMessages((prev) => ({ ...prev, [d.id]: "Couldn't read a time — type it in" }));
        return;
      }
      const next = { ...details, callTime: value, jobTime: value.slice(11, 16), jobDateTouched: true };
      await setBoardUpCancelled(d.id, next);
      // Optimistic, no reload: a reload would collapse the open dropdown.
      setInvoices((prev) => prev.map((inv) => (inv.id === d.id ? { ...inv, boardup_details: next } : inv)));
      const readDate = value.slice(0, 10);
      setCallOcrMessages((prev) => ({
        ...prev,
        [d.id]:
          readDate !== anchor
            ? `Call time read from screenshot. The job date still shows ${anchor} — change it to ${readDate} in the job to match the call.`
            : 'Call time read from screenshot',
      }));
    } catch {
      setCallOcrMessages((prev) => ({ ...prev, [d.id]: "Couldn't read a time — type it in" }));
    } finally {
      setCallOcrBusyId(null);
    }
  };

  const downloadCsv = () => {
    const rows = invoices
      .filter((d) => d.template === 'boardup')
      .map((d) => ({
        jobNumber: d.invoice_number,
        completed: !!d.completed,
        createdAt: d.created_at,
        details: asBoardUpDetails(d.boardup_details),
      }));
    const blob = new Blob([buildBoardUpCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aquick-jobs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const q = search.trim().toLowerCase();
  const statusFilterActive = isBoardUp && boardUpStatus !== 'all';
  const visible = invoices
    .filter((d) => {
      if (overdueOnly && !isOverdue(d)) return false;
      // Dan, Dec 13: a chosen History status shows only matching board-up
      // jobs; at All statuses every row (board-up or not) is unaffected.
      if (statusFilterActive) {
        if (d.template !== 'boardup') return false;
        if (!matchesBoardUpStatus(d, asBoardUpDetails(d.boardup_details), boardUpStatus)) return false;
      }
      if (!q) return true;
      const bu = d.template === 'boardup' ? asBoardUpDetails(d.boardup_details) : null;
      const hay = [
        d.invoice_number ?? '',
        d.po_number ?? '',
        d.notes ?? '',
        d.property_address ?? '',
        d.agent_name ?? '',
        d.customer_id ? customers[d.customer_id]?.name ?? '' : '',
        // Dan, Dec 13: board-up search covers address, city, customer,
        // case, officer, and crew.
        ...(bu
          ? [
              bu.streetAddress,
              bu.city,
              bu.cityName,
              bu.otherCustomerName,
              bu.caseNumber,
              bu.requestingOfficer,
              bu.crew,
              bu.additionalCrew,
            ]
          : []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    // Dan, Oct 26: board-up history sorts by the job's own date, newest first.
    .sort((a, b) => {
      if (a.template !== 'boardup' || b.template !== 'boardup') return 0;
      return (b.invoice_date ?? '').localeCompare(a.invoice_date ?? '');
    });

  return (
    <div>
      <BackButton />
      <h1 className="page-title">Invoices</h1>
      <p className="page-sub">
        Invoices for <strong>{activeBusiness.display_name}</strong>. Drafts are works in progress;
        issued invoices are finalized and read-only.
      </p>

      <div className="btn-row" style={{ marginBottom: 20 }}>
        <Link className="btn btn-primary" to="/invoices/new">
          {activeBusiness.default_template === 'boardup' ? 'New Job' : 'New invoice'}
        </Link>
        <div style={{ flex: 1, minWidth: 200, maxWidth: 340 }}>
          <TextField
            placeholder={isBoardUp ? 'Search by address' : 'Search address, invoice #, agent…'}
            aria-label={isBoardUp ? 'Search by address' : 'Search invoices'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {isBoardUp && (
          <div className="bu-history-status-select">
            <select
              className="input"
              aria-label="Status"
              value={boardUpStatus}
              onChange={(e) => setBoardUpStatus(e.target.value as BoardUpStatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="done">Done</option>
              <option value="invoiced">Invoiced</option>
              <option value="cancelled">Cancelled</option>
              <option value="emergency">Emergency</option>
            </select>
          </div>
        )}
        <label className="checkbox-row" style={{ alignSelf: 'center' }}>
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
          />
          Overdue only
        </label>
      </div>

      <div className="btn-row" style={{ marginBottom: 20 }} role="tablist" aria-label="Filter invoices">
        {(['all', 'draft', 'issued', 'void', 'trash'] as const).map((f) => (
          <Button
            key={f}
            variant={filter === f ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => { setFilter(f); setSelected({}); }}
          >
            {f === 'all' ? 'All' : f === 'draft' ? 'Drafts' : f === 'issued' ? 'Issued' : f === 'void' ? 'Void' : 'Trash'}
          </Button>
        ))}
      </div>

      {filter === 'trash' && (
        <Alert kind="info">
          Trash — deleted invoices stay here for 30 days and can be restored. Only deleting from Trash is permanent.
        </Alert>
      )}

      {error && <Alert kind="error">{error}</Alert>}
      {deleteError && <Alert kind="error">{deleteError}</Alert>}
      {bulkError && <Alert kind="error">{bulkError}</Alert>}
      {isOwner && (
        <div className="btn-row" style={{ marginBottom: 16, alignItems: 'center' }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const all = Object.fromEntries(visible.map((d) => [d.id, true]));
              setSelected(all);
            }}
          >
            Select all visible ({visible.length})
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSelected({})}
          >
            Clear selection
          </Button>
          {Object.values(selected).filter(Boolean).length > 0 && (
            <>
              {filter === 'trash' && (
                <Button variant="secondary" size="sm" onClick={restoreSelected}>
                  Restore selected ({Object.values(selected).filter(Boolean).length})
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setBulkTarget(visible.filter((d) => selected[d.id]))}
              >
                {filter === 'trash'
                  ? `Delete permanently selected (${Object.values(selected).filter(Boolean).length})`
                  : `Delete selected (${Object.values(selected).filter(Boolean).length})`}
              </Button>
            </>
          )}
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            {filter === 'trash'
              ? 'Delete from Trash is permanent — restore first if you are unsure.'
              : 'Delete moves invoices to Trash — they can be restored for 30 days.'}
          </span>
        </div>
      )}
      {isBoardUp && boardUpStats && (
        <div className="btn-row" style={{ marginBottom: 16, alignItems: 'center' }}>
          <span className="badge">{boardUpStats.jobs} JOBS LOGGED</span>
          <span className="badge">{boardUpStats.emergency} EMERGENCY</span>
          <span className="badge">{boardUpStats.sheets} PLYWOOD SHEETS EST.</span>
          <Button variant="secondary" size="sm" onClick={downloadCsv}>
            Download CSV
          </Button>
        </div>
      )}
      {loading ? (
        <p>Loading…</p>
      ) : visible.length === 0 ? (
        <EmptyState
          title={
            q || overdueOnly || statusFilterActive
              ? 'No invoices match'
              : filter === 'issued'
                ? 'No issued invoices'
                : filter === 'draft'
                  ? 'No drafts'
                  : 'No invoices'
          }
          body={
            q || overdueOnly || statusFilterActive
              ? 'Try widening the search or clearing the filters.'
              : filter === 'issued'
                ? 'Issued invoices appear here after you print / finalize a draft.'
                : 'Drafts you save appear here. Invoice numbers are assigned automatically.'
          }
          action={
            <Link className="btn btn-primary" to="/invoices/new">
              {activeBusiness.default_template === 'boardup' ? 'New Job' : 'New invoice'}
            </Link>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="grid">
            <thead>
              <tr>
                {isOwner && <th aria-label="Select"></th>}
                <th>Invoice</th>
                <th>Customer</th>
                <th>Date</th>
                <th>Total</th>
                <th>Balance</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => {
                const bu = d.template === 'boardup' ? asBoardUpDetails(d.boardup_details) : null;
                const buCounts = bu ? effectiveOpeningCounts(bu) : null;
                const buSheets = buCounts
                  ? estimateBoardUp(buCounts.windows, buCounts.doors, buCounts.sliders, buCounts.garageDoors, buCounts.acUnits).sheets
                  : 0;
                const buResponseMinutes = bu ? boardUpResponseMinutes(bu.callTime, bu.photoTakenAt) : null;
                const buCancelMinutes = bu ? boardUpCancelMinutes(d.created_at, bu.cancelledAt) : null;
                return (
                <tr key={d.id}>
                  {isOwner && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select invoice #${d.invoice_number ?? d.draft_key}`}
                        checked={!!selected[d.id]}
                        onChange={(e) =>
                          setSelected((s) => ({ ...s, [d.id]: e.target.checked }))
                        }
                      />
                    </td>
                  )}
                  <td>
                    {bu && (
                      <>
                        {/* Dan, Dec 13 History card: date upper left, Invoiced
                            upper right, TODAY badge only on today's cards. */}
                        <div className="bu-history-top">
                          <span className="bu-history-date">{d.invoice_date}</span>
                          {(d.invoice_date ?? '').slice(0, 10) === localToday() && (
                            <span className="badge bu-history-today">TODAY</span>
                          )}
                          {bu.invoiced && (
                            <span className="badge badge-issued bu-history-invoiced">✓ Invoiced</span>
                          )}
                        </div>
                      </>
                    )}
                    {d.template === 'commission' && d.property_address ? (
                      <strong>{d.property_address}</strong>
                    ) : d.invoice_number ? (
                      <strong>{d.template === 'boardup' ? 'Job' : 'Invoice'} #{d.invoice_number}</strong>
                    ) : (
                      <strong>{d.draft_key}</strong>
                    )}
                    {d.template === 'commission' && (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        Commission
                      </span>
                    )}
                    {d.template === 'boardup' && (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        Board-Up
                      </span>
                    )}
                    {d.template === 'commission' && d.invoice_number && (
                      <div style={{ fontSize: 13, color: 'var(--muted)' }}>#{d.invoice_number}</div>
                    )}
                    {d.template === 'boardup' && d.invoice_number && (
                      <div style={{ fontSize: 13, color: 'var(--muted)' }}>Job #{d.invoice_number}</div>
                    )}
                    {d.revision_no > 1 && (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        Rev {d.revision_no}
                      </span>
                    )}
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                      Updated {new Date(d.updated_at).toLocaleString()}
                    </div>
                    {isOwner && d.created_by && creatorEmails[d.created_by] && (
                      <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                        By {creatorEmails[d.created_by]}
                      </div>
                    )}
                    {bu && buCounts && (
                      <>
                        {bu.streetAddress.trim() && (
                          <div>
                            <a
                              className="bu-history-waze"
                              href={wazeUrl(bu.streetAddress, bu.city, bu.state)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {bu.streetAddress}
                            </a>
                          </div>
                        )}
                        <div className="bu-history-info">
                          Crew: {bu.crew}
                          {bu.additionalCrew.trim() ? ` + ${bu.additionalCrew.trim()}` : ''} · Openings:{' '}
                          {buCounts.total} · Sheets: {buSheets} · Photos: {bu.photos.length}
                        </div>
                        {(bu.callPhoto || bu.callTime) && (
                          <details
                            className="bu-history-call"
                            onToggle={(e) => {
                              if (e.currentTarget.open) void loadCallPhotoUrl(d, bu);
                            }}
                          >
                            <summary>
                              Call received{bu.callTime ? ` ${formatBoardUpDateTime(bu.callTime)}` : ''}
                            </summary>
                            <div className="bu-history-call-body">
                              {bu.callTime && <div>Call time: {formatBoardUpDateTime(bu.callTime)}</div>}
                              {buResponseMinutes !== null && (
                                <div>Response time: {buResponseMinutes} min (call to first picture)</div>
                              )}
                              {bu.callPhoto && !bu.callTime && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="bu-history-ocr-btn"
                                  disabled={callOcrBusyId === d.id}
                                  onClick={() => void readCallTime(d, bu)}
                                >
                                  Read the time from the screenshot
                                </Button>
                              )}
                              {callOcrMessages[d.id] && (
                                <div className="bu-history-ocr-status" aria-live="polite">
                                  {callOcrMessages[d.id]}
                                </div>
                              )}
                              {bu.callPhoto &&
                                (callPhotoUrls[d.id] ? (
                                  <img
                                    className="bu-history-call-thumb"
                                    src={callPhotoUrls[d.id]}
                                    alt="Call picture"
                                  />
                                ) : callPhotoErrors[d.id] ? (
                                  <div className="bu-history-ocr-status">{callPhotoErrors[d.id]}</div>
                                ) : (
                                  <div style={{ marginTop: 8 }}>Loading call picture…</div>
                                ))}
                            </div>
                          </details>
                        )}
                      </>
                    )}
                  </td>
                  <td>{d.customer_id ? customers[d.customer_id]?.name ?? '—' : d.property_address ?? '—'}</td>
                  <td style={{ fontSize: 14 }}>{d.invoice_date}</td>
                  <td>${centsToDollars(d.total_cents)}</td>
                  <td>
                    {d.status === 'issued' ? (
                      <>${centsToDollars(Math.max(0, d.total_cents - d.amount_paid_cents))}</>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {d.status === 'issued' ? (
                      <span className="badge badge-issued">Issued</span>
                    ) : d.status === 'void' ? (
                      <span className="badge badge-void">Void</span>
                    ) : (
                      <span className="badge badge-draft">Draft</span>
                    )}{' '}
                    {d.status === 'issued' && (
                      <span className="badge badge-draft">
                        {paymentStatusOf(d.total_cents, d.amount_paid_cents).toUpperCase()}
                      </span>
                    )}
                    {emailByInvoice[d.id] && (
                      <div style={{ marginTop: 4 }}>
                        <span className={`badge ${emailByInvoice[d.id].status === 'bounced' || emailByInvoice[d.id].status === 'failed' ? 'badge-void' : 'badge-issued'}`}>
                          ✉ {emailStatusLabel(emailByInvoice[d.id].status)}
                        </span>
                      </div>
                    )}
                    {isOverdue(d) && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-draft">OVERDUE</span>
                      </div>
                    )}
                    {d.template === 'boardup' && !!d.completed && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-issued">DONE</span>
                      </div>
                    )}
                    {bu && bu.cancelledAt && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-void">CANCELLED</span>
                        <div style={{ marginTop: 2, fontSize: 13, color: 'var(--muted)' }}>
                          {formatBoardUpDateTime(bu.cancelledAt)}
                          {buCancelMinutes !== null ? ` · ${buCancelMinutes} min from start` : ''}
                        </div>
                        {/* Dan, Dec 13: cancelled time editable from History. */}
                        <label className="bu-history-cancelled-label">
                          Cancelled time
                          <input
                            className="input bu-history-cancelled-input"
                            type="datetime-local"
                            value={isoToLocalInput(bu.cancelledAt)}
                            onChange={(e) => void updateCancelledTime(d, bu, e.target.value)}
                          />
                        </label>
                      </div>
                    )}
                    {d.deleted_at && (
                      <div style={{ marginTop: 4, fontSize: 13, color: 'var(--muted)' }}>
                        Deleted {new Date(d.deleted_at).toLocaleDateString()}
                      </div>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    {filter !== 'trash' && (
                      <>
                        <Link className="btn btn-secondary btn-sm" to={`/invoices/${d.id}`}>
                          Open
                        </Link>{' '}
                      </>
                    )}
                    {filter !== 'trash' && d.template === 'boardup' && (
                      <Button variant="ghost" size="sm" onClick={() => toggleDone(d)}>
                        {d.completed ? 'Reopen' : 'Mark done'}
                      </Button>
                    )}{' '}
                    {filter !== 'trash' && d.template === 'boardup' && (
                      <Button variant="ghost" size="sm" onClick={() => toggleInvoiced(d)}>
                        {bu?.invoiced ? '✓ Invoiced' : 'Mark invoiced'}
                      </Button>
                    )}{' '}
                    {filter !== 'trash' && d.template === 'boardup' && (
                      <Button variant="ghost" size="sm" onClick={() => toggleCancelled(d)}>
                        {bu?.cancelledAt ? 'Undo cancel' : 'Cancel job'}
                      </Button>
                    )}{' '}
                    {isOwner && filter === 'trash' && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => restoreOne(d)}>
                          Restore
                        </Button>{' '}
                        <Button variant="ghost" size="sm" onClick={() => setPermanentTarget(d)}>
                          Delete permanently
                        </Button>
                      </>
                    )}
                    {isOwner && filter !== 'trash' && (
                      <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(d)}>
                        Delete
                      </Button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {deleteTarget && (
        <Modal title={`Move invoice #${deleteTarget.invoice_number ?? deleteTarget.draft_key} to Trash?`} onClose={() => !deleting && setDeleteTarget(null)}>
          <p>
            {deleteTarget.status === 'issued'
              ? `This invoice is issued${deleteTarget.amount_paid_cents > 0 ? ` and $${centsToDollars(deleteTarget.amount_paid_cents)} has been paid on it` : ''} — `
              : deleteTarget.status === 'void'
                ? 'This invoice is void — '
                : ''}
            Move invoice #{deleteTarget.invoice_number ?? deleteTarget.draft_key} (
            {deleteTarget.customer_id ? customers[deleteTarget.customer_id]?.name ?? deleteTarget.property_address ?? '—' : deleteTarget.property_address ?? '—'}
            , ${centsToDollars(deleteTarget.total_cents)}) to Trash? Nothing is removed — you can restore it from Trash for 30 days.
          </p>
          <div className="btn-row">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Moving…' : 'Move to Trash'}
            </Button>
          </div>
        </Modal>
      )}
      {permanentTarget && (
        <Modal title={`Delete invoice #${permanentTarget.invoice_number ?? permanentTarget.draft_key} permanently?`} onClose={() => !permanentDeleting && setPermanentTarget(null)}>
          <p>
            Delete invoice #{permanentTarget.invoice_number ?? permanentTarget.draft_key} (
            {permanentTarget.customer_id ? customers[permanentTarget.customer_id]?.name ?? permanentTarget.property_address ?? '—' : permanentTarget.property_address ?? '—'}
            , ${centsToDollars(permanentTarget.total_cents)}) permanently? Its stored PDF and photos go with it. This cannot be undone — there is no way to get it back.
          </p>
          <div className="btn-row">
            <Button variant="secondary" onClick={() => setPermanentTarget(null)} disabled={permanentDeleting}>
              Cancel
            </Button>
            <Button onClick={confirmPermanentDelete} disabled={permanentDeleting}>
              {permanentDeleting ? 'Deleting…' : 'Delete permanently'}
            </Button>
          </div>
        </Modal>
      )}
      {bulkTarget && (
        <Modal title={filter === 'trash' ? `Delete ${bulkTarget.length} invoices permanently?` : `Move ${bulkTarget.length} invoices to Trash?`} onClose={() => !bulkDeleting && setBulkTarget(null)}>
          <p>
            {filter === 'trash'
              ? 'Delete these invoices permanently? Their stored PDFs and photos go with them. This cannot be undone — there is no way to get them back.'
              : 'Move these invoices to Trash? Nothing is removed — you can restore them from Trash for 30 days.'}
          </p>
          <p style={{ fontSize: 14 }}>
            {bulkTarget.map((d) => `#${d.invoice_number ?? d.draft_key} — ${d.status} — $${centsToDollars(d.total_cents)}`).join(', ')}
          </p>
          <div className="btn-row">
            <Button variant="secondary" onClick={() => setBulkTarget(null)} disabled={bulkDeleting}>
              Cancel
            </Button>
            <Button onClick={confirmBulkDelete} disabled={bulkDeleting}>
              {bulkDeleting ? 'Deleting…' : filter === 'trash' ? `Delete ${bulkTarget.length} permanently` : `Move ${bulkTarget.length} to Trash`}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
