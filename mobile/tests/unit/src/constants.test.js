import { SUBSCRIPTION_PRODUCT_IDS, SUBSCRIPTION_PRODUCT_ID_MONTHLY, SUBSCRIPTION_PRODUCT_ID_YEARLY } from '../../../src/constants';

it('product ids match App Store Connect (must not change)', () => {
  expect([SUBSCRIPTION_PRODUCT_ID_MONTHLY, SUBSCRIPTION_PRODUCT_ID_YEARLY]).toEqual(['caiddie_pro_monthly', 'caiddie_pro_yearly']);
  expect(SUBSCRIPTION_PRODUCT_IDS).toEqual(['caiddie_pro_monthly', 'caiddie_pro_yearly']);
});
