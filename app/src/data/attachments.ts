import { requireSupabase } from '../lib/supabase';
import type { Invoice } from '../db/types';
import { logAuditEvent } from './audit';

const BUCKET = 'invoice-attachments';
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

function timesheetPath(workspaceId: string, invoice: Invoice): string {
  return `${workspaceId}/${invoice.business_id}/${invoice.id}/timesheet.pdf`;
}

/**
 * Uploads a timesheet PDF for an invoice and links it on the invoice record.
 * Replaces any existing timesheet. Returns the storage path and the invoice's
 * new updated_at (attaching bumps it, so editors must re-sync their save guard).
 */
export async function uploadTimesheet(
  workspaceId: string,
  invoice: Invoice,
  file: File,
  onStep?: (msg: string) => void,
): Promise<{ path: string; updatedAt: string }> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) throw new Error(`The timesheet must be a PDF file (that file came through as ${file.type || 'an unknown type'}).`);
  if (file.size > MAX_BYTES) throw new Error('The timesheet PDF must be under 10 MB.');
  if (invoice.status === 'void') throw new Error('Cannot attach a timesheet to a voided invoice.');

  const sb = requireSupabase();
  const path = timesheetPath(workspaceId, invoice);
  onStep?.('Uploading to storage…');
  const { error: upErr } = await sb.storage
    .from(BUCKET)
    .upload(path, file, { contentType: 'application/pdf', upsert: true });
  if (upErr) throw upErr;

  onStep?.('Saving to the invoice…');
  const { data: updated, error: dbErr } = await sb
    .from('invoices')
    .update({ timesheet_path: path })
    .eq('id', invoice.id)
    .select('updated_at')
    .single();
  if (dbErr) throw dbErr;

  await logAuditEvent(invoice.business_id, invoice.id, 'timesheet_attached', {
    invoice_number: invoice.invoice_number,
    filename: file.name,
  }).catch(() => { /* audit is non-critical */ });

  return { path, updatedAt: (updated as { updated_at: string }).updated_at };
}

/** Removes the timesheet file and clears it from the invoice record. */
export async function removeTimesheet(workspaceId: string, invoice: Invoice): Promise<{ updatedAt: string }> {
  const sb = requireSupabase();
  const path = invoice.timesheet_path ?? timesheetPath(workspaceId, invoice);
  const { error: rmErr } = await sb.storage.from(BUCKET).remove([path]);
  if (rmErr) throw rmErr;
  const { data: updated, error: dbErr } = await sb
    .from('invoices')
    .update({ timesheet_path: null })
    .eq('id', invoice.id)
    .select('updated_at')
    .single();
  if (dbErr) throw dbErr;

  await logAuditEvent(invoice.business_id, invoice.id, 'timesheet_removed', {
    invoice_number: invoice.invoice_number,
  }).catch(() => { /* audit is non-critical */ });

  return { updatedAt: (updated as { updated_at: string }).updated_at };
}

/** Short-lived download URL for a stored timesheet. */
export async function timesheetDownloadUrl(path: string): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 120);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not create download link.');
  return data.signedUrl;
}

const PHOTO_MAX_BYTES = 10 * 1024 * 1024; // 10 MB per photo

function boardUpPhotoPath(workspaceId: string, businessId: string, invoiceId: string, file: File): string {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || 'jpg';
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${workspaceId}/${businessId}/${invoiceId}/boardup/photo-${stamp}-${rand}.${ext}`;
}

/**
 * Uploads one board-up job photo to private storage. Returns the storage path
 * (recorded in boardup_details.photos). Plain upload — no picker workarounds;
 * the caller uses a simple file input.
 */
export async function uploadBoardUpPhoto(
  workspaceId: string,
  businessId: string,
  invoiceId: string,
  file: File,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`That file (${file.type || 'unknown type'}) is not an image — photos only.`);
  }
  if (file.size > PHOTO_MAX_BYTES) throw new Error('Each photo must be under 10 MB.');
  const sb = requireSupabase();
  const path = boardUpPhotoPath(workspaceId, businessId, invoiceId, file);
  const { error } = await sb.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

/**
 * Uploads an information-only board-up picture (call picture, cancellation
 * screenshot) to private storage. The prefixed path keeps it separate from
 * boardup_details.photos, so it never enters the job photos or any PDF.
 */
async function uploadBoardUpInfoPhoto(
  prefix: string,
  workspaceId: string,
  businessId: string,
  invoiceId: string,
  file: File,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`That file (${file.type || 'unknown type'}) is not an image — photos only.`);
  }
  if (file.size > PHOTO_MAX_BYTES) throw new Error('Each photo must be under 10 MB.');
  const sb = requireSupabase();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || 'jpg';
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  const path = `${workspaceId}/${businessId}/${invoiceId}/boardup/${prefix}-${stamp}-${rand}.${ext}`;
  const { error } = await sb.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

/**
 * Uploads the picture of the incoming call to private storage. Returns the
 * storage path (recorded in boardup_details.callPhoto). Dan, Nov 7: the call
 * picture is information only — a `call-photo-` path keeps it separate from
 * boardup_details.photos, so it never enters the job photos or any PDF.
 */
export async function uploadBoardUpCallPhoto(
  workspaceId: string,
  businessId: string,
  invoiceId: string,
  file: File,
): Promise<string> {
  return uploadBoardUpInfoPhoto('call-photo', workspaceId, businessId, invoiceId, file);
}

/**
 * Uploads the cancellation screenshot to private storage. Returns the
 * storage path (recorded in boardup_details.cancellationPhoto). Dan,
 * Dec 13: information only, never in the Pictures PDF — a
 * `cancellation-photo-` path keeps it separate from boardup_details.photos.
 */
export async function uploadBoardUpCancellationPhoto(
  workspaceId: string,
  businessId: string,
  invoiceId: string,
  file: File,
): Promise<string> {
  return uploadBoardUpInfoPhoto('cancellation-photo', workspaceId, businessId, invoiceId, file);
}

/** Removes a board-up job photo from storage. */
export async function removeBoardUpPhoto(path: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.storage.from(BUCKET).remove([path]);
  if (error) throw error;
}

/** Short-lived view URL for a stored board-up photo (5 minutes). */
export async function boardUpPhotoUrl(path: string): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not create photo link.');
  return data.signedUrl;
}

/**
 * Storage upload time (ISO-8601) of a board-up photo, or null.
 * Last-resort taken-at time for photos whose EXIF can't be read — photos are
 * uploaded at the job site, so upload time is within minutes of the shot.
 */
export async function boardUpPhotoUploadedAt(path: string): Promise<string | null> {
  try {
    const sb = requireSupabase();
    const slash = path.lastIndexOf('/');
    if (slash <= 0) return null;
    const dir = path.slice(0, slash);
    const name = path.slice(slash + 1);
    const { data, error } = await sb.storage.from(BUCKET).list(dir, { search: name });
    if (error || !data) return null;
    const match = data.find((f) => f.name === name);
    return match?.created_at ?? null;
  } catch {
    return null;
  }
}
