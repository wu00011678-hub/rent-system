export type BillStatus = 'draft' | 'issued' | 'submitted' | 'partial' | 'paid';
export type Priority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';
export type RenewalStatus = 'pending' | 'renewing' | 'not_renewing';

export interface Building { id: string; addressKeyword: string }
export interface Tenant {
  id: string; unitId: string; name: string; phoneLast4: string | null;
  lineUserId: string | null; lineStatus: 'active' | 'blocked';
  isPrimaryContact: boolean; isActive: boolean;
}
export interface Unit { id: string; buildingId: string; roomNo: string; type: 'room' | 'shop' }
export interface Bill {
  id: string; unitId: string; period: string; total: number;
  status: BillStatus; hasElectricity: boolean; remindersPaused: boolean;
  /** 約定延後繳納日（內部標註）。 */
  deferredUntil?: string | null;
}
export type LeaseStatus = 'active' | 'ended' | 'terminated';
export interface Lease { id: string; unitId: string; endDate: string; renewalStatus: RenewalStatus; status?: LeaseStatus }
