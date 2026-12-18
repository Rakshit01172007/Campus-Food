import { OFFER, type Address, type DeliveryEstimate, type Mode, type Outlet, type Slot } from "./catalog";

export type Role = "student" | "owner" | "admin" | "intern";
export type Actor = { role: Role; name: string; id: string; email?: string; outletId?: string; course?: string; verified?: boolean; enrollment?: "Pending" | "Verified" | "Rejected"; partnerRequest?: string; birthday?: string; suspended?: boolean; registeredAt?: string };
export type Line = { id: string; name: string; qty: number; price: number };
export type Bill = { subtotal: number; discount: number; delivery: number; total: number; deliveryEstimate?: DeliveryEstimate; deliveryMeals?: number };
export type Order = { id: string; user: string; outlet: string; lines: Line[]; mode: Mode; address?: Address; at: string; step: number; rider?: string; pickupTime?: string; bill: Bill; payment: "Simulated" | "Razorpay test"; reference: string };
export type Membership = { id: string; user: string; outlet: string; planId: string; name: string; mode: Mode; fee: number; slots: Slot[]; total: number; remaining: number; start: string; expiry: string; status: "Active" | "Paused" | "Cancelled"; reference: string; paid: number; at: string; deliveryPaid?: number; address?: Address };
export type Poll = { id: string; outlet: string; slot: Slot; date: string; close: string; options: string[]; counts: number[]; confirmed?: number; closed?: boolean; myVote?: number };
export type Redemption = { id: string; code: string; user: string; outlet: string; membership: string; slot: Slot; date: string; expires: number; used?: boolean; order?: string };
export type Application = { id: string; user: string; name: string; email: string; enrollment: string; course: string; year: string; department: string; availability: string; motivation: string; contact: string; status: "Submitted" | "Under review" | "Approved" | "Rejected" | "Enrolled" };
export type Intern = { user: string; name?: string; supervisor: string; stipend: number; paid: number; shift: string; attendance: string; hours: number; feedback: string;
  tasks: { id: string; title: string; done: boolean; due?: string }[];
  reports: { text: string; at: string }[];
  claims: { id: string; note: string; amount: number; status: "Pending" | "Approved" | "Rejected" }[];
  attendanceLog?: { date: string; shift: string; status: string; hours: number }[];
  stipendLog?: { month: string; stipend: number; paid: number }[];
};
export type Expense = { id: string; outlet: string; category: string; note: string; amount: number; date: string };
export type Daily = { outlet: string; date: string; slot: Slot; dish: string; source?: "seed" | "owner" | "poll" };
export type Campaign = {
  id: string; name: string; audience: "Birthday" | "Campus"; offer: "Discount" | "Add-on"; outlet?: string; dish?: string;
  amount: number; budget: number; minimum: number; starts: string; ends: string; enabled: boolean;
};
export type RewardUse = { campaign: string; user: string; order: string; amount: number; date: string };
export type Reward = Campaign & { redeemed?: RewardUse; dishName?: string };
export type Notification = { id: string; title: string; message: string; at: string };
export type AuditEntry = { id: string; actor: string; name: string; action: string; record?: string; at: string };
export type SupportTicket = { id: string; user: string; order?: string; outlet?: string; subject: string; message: string; at: string; status: "Open" | "In review" | "Resolved"; reply?: string; rating?: number };
export type PaymentReview = { reference: string; status: string; refunded: number; checkedAt: string };
export type PartnershipRecord = { contact: string; reviewDate: string; updatedAt: string };
export type Snapshot = {
  actor: Actor | null; outlets: Outlet[]; orders: Order[]; memberships: Membership[]; polls: Poll[];
  redemptions: Redemption[]; applications: Application[]; interns: Intern[]; expenses: Expense[];
  menus: Daily[]; students: Actor[]; partnership: string; payments: "Simulated" | "Razorpay test" | "Unavailable";
  demo?: boolean; authReady?: boolean; partnerRequests?: Pick<Actor, "id" | "name" | "email" | "partnerRequest">[];
  rewards?: Reward[]; campaigns?: (Campaign & { spent: number; redemptions: number })[]; notifications?: Notification[];
  staffSetup?: boolean; accounts?: Omit<Actor, "birthday">[]; audit?: AuditEntry[]; support?: SupportTicket[];
  feedback?: Pick<SupportTicket, "id" | "order" | "message" | "at" | "rating">[];
  paymentReviews?: PaymentReview[]; partnershipRecord?: PartnershipRecord;
  pendingPayments?: { id: string; outlet: string; total: number; plan: boolean; at: string }[];
};
export type Purchase = { outlet: string; items: { id: string; qty: number }[]; planId?: string; mode: Mode; address?: Address; pickupTime?: string; coupon?: string; reward?: string };

export function billFor(subtotal: number, mode: Mode, coupon: string | undefined, membership: boolean, rewardDiscount?: number, estimate?: DeliveryEstimate, meals = 1): Bill {
  const discount = rewardDiscount ?? (!membership && coupon?.toUpperCase() === OFFER && subtotal >= 149 ? 30 : 0);
  const delivery = mode === "Delivery" ? (estimate?.fee ?? 0) * (membership ? meals : 1) : 0;
  return { subtotal, discount, delivery, total: subtotal - discount + delivery,
    ...(mode === "Delivery" && estimate ? { deliveryEstimate: estimate } : {}),
    ...(mode === "Delivery" && membership ? { deliveryMeals: meals } : {}) };
}
