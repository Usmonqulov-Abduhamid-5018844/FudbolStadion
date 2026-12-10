import { Payments } from '@prisma/client';
import { Context } from 'telegraf';
import { scheduleType } from './interface/enum';
import { Actor } from 'src/common/actor/actor';

export interface ISession {
  name: string | null;
  lang: string | null;
  step: string | null;
  admin_photoMessageId: number | null;
  ownerId: number | null;
  currentPage: string | null;
  ownerMenuMessageId: number | null;
  scheduleId: number | null;
  historyPage: string | null;
  advertisement_step: string | null;
  admin_step: string | null;
  admin_bron_name: string | null;
  admin_bron_phone: string | null;
  admin_booking_messages: number[] | null;
  confirment_messageId: number | null;
  admin_messageId: number | null;
  stadion_step: string | null;
  owner_registor: registerOwner;
  user_registor: registorUser;
  stadion: Stadion;
  pendingBooking?: PendingBookingSession;
  adminOwnerSearch?: {
    active: boolean;
    promptMessageId: number;
  } | null;
  maxCount?: string | null;
  mini?: boolean | null;
  ownerStadions?: number[];
  stadionMessages?: number[];
  stadionFavoritMessages?: number[];
  bookingBrones?: number[];
  booking_step: string | null;
  ownerActiveBooking?: number[];
  advertisements?: number[];
  linkes?: any[];
  kalanConfirment?: number[];
  ownerBrons: string | null;
  ownerDataFilter: string | null;
  user_step: string | null;
  user_step_messageId?: number[];
  partnerFor?:  number| null

  advertisement: {
    title: string | null;
    description: string | null;
    image: string | null;
    stadionId: number | null;
    isAllStadiums: boolean;
  };
  managerPick: number[];
  stadionFromSearch?: boolean;
}
export interface Stadion {
  step: number;
  name: string | null;
  lockation: string | null;
  latitude: number | null;
  longitude: number | null;
  price: string | null | number;
  max_count: number | null;
  image: string | null;
  region_id: number | null;
  region_item_id: number | null;
  owner_id: number | null;
  length: string | null | number;
  width: string | null | number;
  payments_type: Payments;
  payments: string | null;
  schedule_day: null | number;
  id: number | null;
  schedule_id: number | null;
  special: Date;
  off: number | null;
}

export interface registerOwner {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  step: string | null;
  id: number | null;
}

export interface registorUser {
  full_name: string | null;
  phone: string | null;
  step: string | null;
  id: number | null;
}

export interface MyContext extends Context {
  session: ISession;
  match?: RegExpMatchArray;
  advertisement: AdvertisementSession;
  actor: Actor | null;
}

export interface AdvertisementSession {
  title: string | null;
  description: string | null;
  image: string | null;
  stadionId: number | null;
  isAllStadiums: boolean;
}

export interface PendingBookingSession {
  stadion_id: number | null;
  user_id: number | null;
  date: Date | null;
  bookingData?: Date | null;
  start_time: string | null;
  end_time: string | null;
  startAt: Date | null;
  endAt: Date | null;
  total_price: number | null;
  payment_method: string | null;
  type?: scheduleType | null;
  pricePerHur?: number | null;
  noshowCount?: number | null;
}
