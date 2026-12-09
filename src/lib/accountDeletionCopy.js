// The public page and the in-app control share this list.
// functions/src/accountDeletion.pure.ts is the server policy.

export const DELETE_CONFIRM_TEXT = '刪除';

/** Same sentence the deleteAccount callable returns. Keep the two copies identical. */
export const CO_OWNER_BLOCK_MESSAGE =
  '你嘅婚禮仲有另一半共同管理。請先喺婚禮設定移除對方，或者聯絡我哋轉移婚禮，之後再刪除帳戶。';

/** Published on the error screen users already see. */
export const SUPPORT_EMAIL = 'cs.savetheday@gmail.com';

export const SUPPORT_REMOVAL_NOTE =
  '如果要刪除保留的付款紀錄，或者 cdn.savetheday.io 上面的賓客相片，請電郵 cs.savetheday@gmail.com。';

export const DELETED_ITEMS = [
  'Firebase 登入帳戶',
  '你建立的婚禮，同埋下面的賓客、座位、簽到、公開座位表、流程同相片記錄',
  '你喺其他人婚禮入面的兄弟姊妹幫手紀錄。主人家的婚禮會留低',
  '你作為共同擁有人的身份。另一位新人的婚禮會留低，只係唔再有你',
  '商戶資料、作品集、查詢，同你發出或收到的報價',
];

export const KEPT_ITEMS = [
  '付款紀錄會保留，包括付款收據（paymentReceipts）同紅包／人情金額審計，用作會計。收據入面的賓客姓名唔會保留',
  '付款截圖（Storage 的 payment-receipts）',
  '賓客相片如果已經上傳到 cdn.savetheday.io，呢個刪除流程刪唔到',
  '其他人帳戶上面的推薦關係，同佢哋自己的婚禮',
];
