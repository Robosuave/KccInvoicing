import { requireSupabase } from '../lib/supabase';
import {
  calculateInvoiceTotals,
  calculateCommissionTotals,
  multiplyQuantity,
  type CalcLine,
  type CalcResult,
} from '../lib/money';
import type { Invoice, InvoiceLine, InvoiceTemplate } from '../db/types';
import type { BoardUpDetails } from '../lib/boardup';

export interface DraftLineInput {
  id?: string;
  item_id?: string | null;
  description: string;
  quantity: string;
  unit_label?: string;
  unit_price_cents: number;
  discount_cents?: number;
  tax_rate?: string;
}

export interface DraftInput {
  business_id: string;
  customer_id?: string | null;
  invoice_date?: string;
  currency?: string;
  invoice_discount_rate?: string;
  invoice_tax_rate?: string;
  shipping_cents?: number;
  notes?: string | null;
  terms?: string | null;
  // payment_instructions is owner-controlled server-side (migration 0016):
  // the database trigger loads it from the business record and ignores any
  // client-supplied value, so it is intentionally absent from DraftInput.
  template?: InvoiceTemplate;
  sale_price_cents?: number;
  commission_pct?: string;
  commission_amount_cents?: number | null;
  processing_fee_cents?: number;
  other_charge_desc?: string | null;
  other_charge_cents?: number;
  agent_name?: string | null;
  second_agent_name?: string | null;
  property_address?: string | null;
  property_city?: string | null;
  property_state?: string | null;
  property_zip?: string | null;
  /** Board-Up job sheet fields (template 'boardup'); null/omitted otherwise. */
  boardup_details?: BoardUpDetails | Record<string, unknown> | null;
  lines: DraftLineInput[];
}

function totalsFor(input: DraftInput): CalcResult {
  if (input.template === 'boardup') {
    // Board-up jobs carry no dollar amounts — material estimates only.
    return {
      subtotalCents: 0,
      lineDiscountCents: 0,
      invoiceDiscountCents: 0,
      discountCents: 0,
      taxableCents: 0,
      taxByRate: [],
      taxCents: 0,
      shippingCents: 0,
      totalCents: 0,
    };
  }
  if (input.template === 'commission') {
    const c = calculateCommissionTotals(
      input.sale_price_cents ?? 0,
      input.commission_pct ?? '0',
      input.processing_fee_cents ?? 0,
      input.other_charge_cents ?? 0,
      input.commission_amount_cents ?? null,
    );
    // Commission invoices have no line items, discounts, tax, or shipping.
    return {
      subtotalCents: c.commissionCents,
      lineDiscountCents: 0,
      invoiceDiscountCents: 0,
      discountCents: 0,
      taxableCents: c.commissionCents,
      taxByRate: [],
      taxCents: 0,
      shippingCents: 0,
      totalCents: c.totalCents,
    };
  }
  const calcLines: CalcLine[] = input.lines.map((l) => ({
    quantity: l.quantity,
    unitPriceCents: l.unit_price_cents,
    discountCents: l.discount_cents ?? 0,
    taxRate: l.tax_rate,
  }));
  return calculateInvoiceTotals(calcLines, {
    invoiceDiscountRate: input.invoice_discount_rate,
    invoiceTaxRate: input.invoice_tax_rate,
    shippingCents: input.shipping_cents ?? 0,
  });
}

/** Columns written for the commission template. */
function commissionColumns(input: DraftInput) {
  return {
    template: input.template ?? 'standard',
    sale_price_cents: input.sale_price_cents ?? 0,
    commission_pct: input.commission_pct ?? '0',
    commission_amount_cents: input.commission_amount_cents ?? null,
    processing_fee_cents: input.processing_fee_cents ?? 0,
    other_charge_desc: input.other_charge_desc ?? null,
    other_charge_cents: input.other_charge_cents ?? 0,
    agent_name: input.agent_name ?? null,
    second_agent_name: input.second_agent_name ?? null,
    property_address: input.property_address ?? null,
    property_city: input.property_city ?? null,
    property_state: input.property_state ?? null,
    property_zip: input.property_zip ?? null,
  };
}

export async function listDrafts(businessId: string): Promise<Invoice[]> {
  return listInvoices(businessId, 'draft');
}

/** List invoices for a business, optionally filtered by status. Trashed
 *  invoices (deleted_at set, migration 0033) are never listed here. */
export async function listInvoices(businessId: string, status?: 'draft' | 'issued' | 'void'): Promise<Invoice[]> {
  const sb = requireSupabase();
  let q = sb
    .from('invoices')
    .select('*')
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false });
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  return data as Invoice[];
}

/** Trash: invoices moved to Trash, newest deleted first. */
export async function listTrashedInvoices(businessId: string): Promise<Invoice[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('invoices')
    .select('*')
    .eq('business_id', businessId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false });
  if (error) throw error;
  return data as Invoice[];
}

/** Mark a board-up job done (or reopen it). Needs migration 0031 on the database. */
export async function setInvoiceCompleted(id: string, completed: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('invoices').update({ completed }).eq('id', id);
  if (error) throw error;
}

/** Dan, Oct 26: toggle the "Mark invoiced" flag stored in boardup_details. */
export async function setBoardUpInvoiced(id: string, details: unknown): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('invoices').update({ boardup_details: details }).eq('id', id);
  if (error) throw error;
}

/** Dan, Nov 7: toggle the "Cancel job" state stored in boardup_details (cancelledAt timestamp). */
export async function setBoardUpCancelled(id: string, details: unknown): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('invoices').update({ boardup_details: details }).eq('id', id);
  if (error) throw error;
}

export async function getDraft(id: string): Promise<{ invoice: Invoice; lines: InvoiceLine[] }> {
  const sb = requireSupabase();
  const { data: invoice, error: iErr } = await sb.from('invoices').select('*').eq('id', id).single();
  if (iErr) throw iErr;
  const { data: lines, error: lErr } = await sb
    .from('invoice_lines')
    .select('*')
    .eq('invoice_id', id)
    .order('position');
  if (lErr) throw lErr;
  return { invoice: invoice as Invoice, lines: (lines ?? []) as InvoiceLine[] };
}

/** Rejects if the promise doesn't settle within ms — a hanging request
 *  must never leave the UI stuck on "Saving…" forever. */
function withTimeout<T>(p: PromiseLike<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out — please check your connection and try again.`)),
      ms,
    );
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Create a draft invoice with its lines and computed totals. */
export async function createDraft(input: DraftInput): Promise<Invoice> {
  const sb = requireSupabase();
  const isCommission = input.template === 'commission';
  const isBoardUp = input.template === 'boardup';
  if (!isCommission && !isBoardUp && input.lines.length === 0) throw new Error('Add at least one line item.');
  const t = totalsFor(input);

  // Assign the business's next invoice number atomically (e.g. Dania Realty starts at 501).
  // The security-definer function both reads and increments, so agents (who cannot
  // update businesses directly) can still create invoices, and concurrent creates
  // can never grab the same number.
  let invoiceNumber: string;
  try {
    const { data, error } = await withTimeout(
      sb.rpc('assign_invoice_number', { b_id: input.business_id }),
      15000,
      'Invoice number assignment',
    );
    if (error) throw error;
    invoiceNumber = data as string;
  } catch (e) {
    // If the rpc itself timed out, don't silently fall through to a second
    // hanging request — surface it.
    if (e instanceof Error && /timed out/.test(e.message)) throw e;
    // Fallback for before migration 0007 is run (owner-only; has a small race).
    const { data: biz, error: bErr } = await withTimeout(
      sb.from('businesses').select('invoice_prefix, next_number').eq('id', input.business_id).single(),
      15000,
      'Business lookup',
    );
    if (bErr) throw bErr;
    invoiceNumber = `${(biz as { invoice_prefix: string }).invoice_prefix ?? ''}${(biz as { next_number: number }).next_number}`;
    const { error: uErr } = await withTimeout(
      sb
        .from('businesses')
        .update({ next_number: (biz as { next_number: number }).next_number + 1 })
        .eq('id', input.business_id),
      15000,
      'Invoice number update',
    );
    if (uErr) throw uErr;
  }

  const { data: invoice, error: iErr } = await withTimeout(
    sb
    .from('invoices')
    .insert({
      business_id: input.business_id,
      customer_id: input.customer_id ?? null,
      status: 'draft',
      invoice_number: invoiceNumber,
      invoice_date: input.invoice_date ?? new Date().toISOString().slice(0, 10),
      currency: input.currency ?? 'USD',
      subtotal_cents: t.subtotalCents,
      discount_cents: t.discountCents,
      tax_cents: t.taxCents,
      shipping_cents: t.shippingCents,
      total_cents: t.totalCents,
      tax_breakdown: t.taxByRate,
      notes: input.notes ?? null,
      terms: input.terms ?? null,
      boardup_details: isBoardUp ? (input.boardup_details ?? null) : null,
      ...commissionColumns(input),
    })
    .select()
    .single(),
    20000,
    'Invoice save',
  );
  if (iErr) throw iErr;

  if (isCommission || isBoardUp) return invoice as Invoice;

  const rows = input.lines.map((l, i) => ({
    invoice_id: (invoice as Invoice).id,
    position: i,
    item_id: l.item_id ?? null,
    description: l.description,
    quantity: l.quantity,
    unit_label: l.unit_label ?? 'each',
    unit_price_cents: l.unit_price_cents,
    discount_cents: l.discount_cents ?? 0,
    tax_rate: l.tax_rate ?? input.invoice_tax_rate ?? '0',
    line_total_cents: multiplyQuantity(l.unit_price_cents, l.quantity),
  }));
  const { error: lErr } = await sb.from('invoice_lines').insert(rows);
  if (lErr) throw lErr;
  return invoice as Invoice;
}

/**
 * Save a draft (autosave target). Replaces lines wholesale and recomputes totals.
 * Refuses to overwrite when the caller's updated_at is older than the stored one
 * (two-tab conflict guard — spec §4).
 */
export async function saveDraft(
  id: string,
  input: DraftInput,
  expectedUpdatedAt: string,
): Promise<Invoice> {
  const sb = requireSupabase();
  const { data: current, error: cErr } = await sb
    .from('invoices')
    .select('updated_at, status')
    .eq('id', id)
    .single();
  if (cErr) throw cErr;
  if ((current as { status: string }).status !== 'draft') {
    throw new Error('Only drafts can be edited. Issued invoices use the revision workflow.');
  }
  if (new Date((current as { updated_at: string }).updated_at) > new Date(expectedUpdatedAt)) {
    throw new Error('This draft was changed in another tab. Reload to merge before saving.');
  }
  const isCommission = input.template === 'commission';
  const isBoardUp = input.template === 'boardup';
  if (!isCommission && !isBoardUp && input.lines.length === 0) throw new Error('Add at least one line item.');
  const t = totalsFor(input);

  const { data: invoice, error: iErr } = await sb
    .from('invoices')
    .update({
      customer_id: input.customer_id ?? null,
      invoice_date: input.invoice_date,
      currency: input.currency ?? 'USD',
      subtotal_cents: t.subtotalCents,
      discount_cents: t.discountCents,
      tax_cents: t.taxCents,
      shipping_cents: t.shippingCents,
      total_cents: t.totalCents,
      tax_breakdown: t.taxByRate,
      notes: input.notes ?? null,
      terms: input.terms ?? null,
      ...(isBoardUp ? { boardup_details: input.boardup_details ?? null } : {}),
      ...commissionColumns(input),
    })
    .eq('id', id)
    .select()
    .single();
  if (iErr) throw iErr;

  // Commission and board-up invoices carry no line rows; clear any left from a template switch.
  const { error: dErr } = await sb.from('invoice_lines').delete().eq('invoice_id', id);
  if (dErr) throw dErr;
  if (isCommission || isBoardUp) return invoice as Invoice;
  const rows = input.lines.map((l, i) => ({
    invoice_id: id,
    position: i,
    item_id: l.item_id ?? null,
    description: l.description,
    quantity: l.quantity,
    unit_label: l.unit_label ?? 'each',
    unit_price_cents: l.unit_price_cents,
    discount_cents: l.discount_cents ?? 0,
    tax_rate: l.tax_rate ?? input.invoice_tax_rate ?? '0',
    line_total_cents: multiplyQuantity(l.unit_price_cents, l.quantity),
  }));
  const { error: lErr } = await sb.from('invoice_lines').insert(rows);
  if (lErr) throw lErr;
  return invoice as Invoice;
}

export async function deleteDraft(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('invoices').delete().eq('id', id).eq('status', 'draft');
  if (error) throw error;
}

/** Mark a draft as issued (final). Idempotent — only transitions from draft. */
export async function markIssued(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('invoices').update({ status: 'issued' }).eq('id', id).eq('status', 'draft');
  if (error) throw error;
}

/** Live totals preview without touching the database. */
export function previewTotals(input: DraftInput) {
  return totalsFor(input);
}
