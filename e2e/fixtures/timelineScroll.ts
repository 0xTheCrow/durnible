import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { TEST_ROOM_ID } from './homeserver';
import { PAGINATION_LIMIT } from '../../src/app/features/room/timeline/timelineState';
import { LATEST_MESSAGE_BOTTOM_TOLERANCE_PX } from '../../src/app/features/room/timeline/hooks/useIsLatestMessageBottomVisible';

export const roomPath = `/home/${encodeURIComponent(TEST_ROOM_ID)}/`;

export const FILLER_COUNT = PAGINATION_LIMIT + 40;
export const STUCK_TO_BOTTOM_PX = 8;
export const SAMPLE_DURATION_MS = 2000;
export const BOOT_TIMEOUT_MS = 20000;
export const TRAILING_SPACE_PX = 24;
export const LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX =
  TRAILING_SPACE_PX + LATEST_MESSAGE_BOTTOM_TOLERANCE_PX;

export const NEWEST_EVENT_ID = `$filler${FILLER_COUNT - 1}`;

export const timelineScrollSelector = '[data-testid="timeline-scroll"]';

export const getDistanceFromBottom = (page: Page): Promise<number> =>
  page.evaluate((selector) => {
    const scrollElement = document.querySelector(selector) as HTMLElement;
    return scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
  }, timelineScrollSelector);

export const openRoomAtLatestMessage = async (page: Page) => {
  await page.goto(roomPath);
  await expect(page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`)).toBeVisible({
    timeout: BOOT_TIMEOUT_MS,
  });
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
};
