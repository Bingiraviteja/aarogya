// Where a consult / visit / order should open for the patient or the doctor, given its status.
// Plain JS: used by the server (home, history, push links) and by screens.

export function consultLink(c) {
  if (!c) return '/';
  const id = c.id;
  if (c.type === 'visit') {
    switch (c.status) {
      case 'intake': return `/visit/location?cid=${id}`;
      case 'pending': return `/v/${id}/pending`;
      case 'booked': return `/v/${id}`;
      case 'checked_in': return `/v/${id}/queue`;
      case 'turn': return `/v/${id}/turn`;
      case 'in_room': return `/v/${id}/room`;
      case 'ended':
      case 'drafting': return `/c/${id}/preparing`;
      case 'sent': return `/c/${id}`;
      default: return `/c/${id}`;
    }
  }
  switch (c.status) {
    case 'intake': return `/c/${id}/doctor`;
    case 'requested': return `/c/${id}/waiting`;
    case 'suggested': return `/c/${id}/new-time`;
    case 'ringing': return `/c/${id}/incoming`;
    case 'missed': return `/c/${id}/missed`;
    case 'in_call': return `/c/${id}/call`;
    case 'ended':
    case 'drafting': return `/c/${id}/preparing`;
    default: return `/c/${id}`;
  }
}

export function doctorConsultLink(c) {
  if (!c) return '/doctor';
  const id = c.id;
  if (c.type === 'visit') {
    switch (c.status) {
      case 'in_room': return `/doctor/room/${id}/live`;
      case 'ended':
      case 'drafting': return `/doctor/room/${id}/pdf`;
      default: return `/doctor/room/${id}`;
    }
  }
  switch (c.status) {
    case 'ringing':
    case 'in_call': return `/doctor/c/${id}/call`;
    case 'missed': return `/doctor/c/${id}/no-answer`;
    case 'ended':
    case 'drafting': return `/doctor/c/${id}/after`;
    case 'sent': return `/doctor/c/${id}/pdf`;
    default: return `/doctor/c/${id}`;
  }
}

export function orderLink(o) {
  if (!o) return '/';
  switch (o.status) {
    case 'finding': return `/o/${o.id}/finding`;
    case 'options': return `/o/${o.id}/stores`;
    case 'quoted': return `/o/${o.id}/confirm`;
    default: return `/o/${o.id}`;
  }
}

export const ACTIVE_CALL = ['requested', 'suggested', 'ringing', 'missed', 'in_call', 'ended', 'drafting'];
export const ACTIVE_VISIT = ['pending', 'booked', 'checked_in', 'turn', 'in_room', 'ended', 'drafting'];
export const ACTIVE_ORDER = ['finding', 'options', 'quoted', 'placed', 'checked', 'packed', 'on_way'];
