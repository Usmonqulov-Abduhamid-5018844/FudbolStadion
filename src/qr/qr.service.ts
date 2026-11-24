import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class QrService {
  private secret = process.env.SECRET_KEY || 'SUPPER_SECRET_KEY';


private sign(data: string): string {
  return createHmac('sha256', this.secret)
    .update(data)
    .digest('base64url')
    .slice(0, 22);
}

async generateQr(bookingId: number, botUsername: string) {
  const exp = Math.floor(Date.now() / 1000) + 15 * 60; // 15 daqiqa
  const body = `${bookingId}_${exp.toString(36)}`;
  const payload = `ci_${body}_${this.sign(body)}`; // ~40 belgi

  const url = `https://t.me/${botUsername}?start=${payload}`;
  const qr = await QRCode.toDataURL(url, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 512,
  });

  return { qr, url };
}

verifyQr(payload: string): { bookingId: number } | null {
  const m = /^ci_(\d+)_([0-9a-z]+)_([A-Za-z0-9_-]{22})$/.exec(payload);
  if (!m) return null;

  const [, id, expB36, sig] = m;
  const a = Buffer.from(sig);
  const b = Buffer.from(this.sign(`${id}_${expB36}`));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  if (parseInt(expB36, 36) < Date.now() / 1000) return null; // muddati o'tgan

  return { bookingId: Number(id) };
}
}
