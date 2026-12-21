export function devReviewEnabled(flag = import.meta.env.VITE_ENABLE_DEV_REVIEW): boolean {
  return flag === 'true' || flag === '1';
}
