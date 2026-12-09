// expo-iap stand-in. Tests set results with e.g. requestPurchase.mockResolvedValue(...).
export const initConnection = jest.fn(async () => true);
export const restorePurchases = jest.fn(async () => {});
export const getAvailablePurchases = jest.fn(async () => []);
export const fetchProducts = jest.fn(async () => [{ id: 'caiddie_pro_monthly' }]);
export const requestPurchase = jest.fn(async () => ({ transactionId: 'T1' }));
export const finishTransaction = jest.fn(async () => {});
