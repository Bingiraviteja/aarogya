// RoomPdf (/doctor/room/:cid/pdf): DocPdf with the hospital-visit wording (back + Change something → RoomLive).
import React from 'react';
import { PdfScreen } from './DocPdf.jsx';

export default function RoomPdf() {
  return <PdfScreen visit />;
}
