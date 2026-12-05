import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  seedSession,
  stubHomeserver,
  textEvent,
  liveMessageEvent,
  reactionEvent,
} from './fixtures/homeserver';
import {
  FILLER_COUNT,
  LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX,
  NEWEST_EVENT_ID,
  SAMPLE_DURATION_MS,
  STUCK_TO_BOTTOM_PX,
  getDistanceFromBottom,
  openRoomAtLatestMessage,
  timelineScrollSelector,
} from './fixtures/timelineScroll';
import { LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX } from '../src/app/features/room/timeline/hooks/useScrollController';

const SLOW_DRAG_STEP_PX = 8;
const SLOW_DRAG_STEP_COUNT = 12;
const SLOW_DRAG_STEPS_PER_ARRIVAL = 2;
const IN_BAND_DRAG_STEP_PX = 2;
const IN_BAND_DRAG_MAX_STEP_COUNT = 40;
const ARRIVAL_SENDER = '@other:matrix.test';

const waitForRenderedFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );

const startTouch = async (page: Page, x: number, y: number) => {
  const cdpSession = await page.context().newCDPSession(page);
  let touchY = y;
  await cdpSession.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y: touchY }],
  });
  return {
    dragDown: async (distancePx: number) => {
      touchY += distancePx;
      await cdpSession.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: touchY }],
      });
      await waitForRenderedFrames(page);
    },
    lift: async () => {
      await cdpSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForRenderedFrames(page);
    },
  };
};

const startTouchOnTimeline = async (page: Page) => {
  const box = await page.locator(timelineScrollSelector).boundingBox();
  if (!box) throw new Error('timeline scroll element has no box');
  return startTouch(page, Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 4));
};

const deliverArrival = async (
  page: Page,
  stub: Awaited<ReturnType<typeof stubHomeserver>>,
  eventId: string
) => {
  stub.pushTimeline([liveMessageEvent(eventId, `touch arrival ${eventId}`, ARRIVAL_SENDER)]);
  await expect(page.locator(`[data-message-id="${eventId}"]`)).toBeAttached();
  await waitForRenderedFrames(page);
};

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

test('leaves the bottom on a slow touch drag up while messages arrive', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  const touch = await startTouchOnTimeline(page);
  for (let step = 1; step <= SLOW_DRAG_STEP_COUNT; step += 1) {
    await touch.dragDown(SLOW_DRAG_STEP_PX);
    const distanceBeforeArrival = await getDistanceFromBottom(page);
    if (
      step % SLOW_DRAG_STEPS_PER_ARRIVAL === 0 &&
      distanceBeforeArrival < LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX
    ) {
      await deliverArrival(page, stub, `$touchArrival${step}`);
      expect(
        await getDistanceFromBottom(page),
        `arrival after drag step ${step} must not move the view toward the bottom`
      ).toBeGreaterThanOrEqual(distanceBeforeArrival - 1);
    }
  }
  await touch.lift();

  expect(await getDistanceFromBottom(page)).toBeGreaterThan(
    LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX
  );
});

test('stays at the newest message when its first reaction lands under a resting touch', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  const newestMessage = page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`);
  const newestMessageBox = await newestMessage.boundingBox();
  if (!newestMessageBox) throw new Error('newest message has no box');
  const touch = await startTouch(
    page,
    Math.round(newestMessageBox.x + newestMessageBox.width / 2),
    Math.round(newestMessageBox.y + newestMessageBox.height / 2)
  );

  stub.pushTimeline([reactionEvent('$reaction', NEWEST_EVENT_ID, '👍')]);
  await expect(newestMessage.getByText('👍')).toBeVisible();
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);

  await touch.lift();
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('holds the view when a message arrives during a drag near the bottom', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  const touch = await startTouchOnTimeline(page);
  for (
    let step = 0;
    step < IN_BAND_DRAG_MAX_STEP_COUNT &&
    (await getDistanceFromBottom(page)) <= LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX;
    step += 1
  ) {
    await touch.dragDown(IN_BAND_DRAG_STEP_PX);
  }
  const distanceBeforeArrival = await getDistanceFromBottom(page);
  expect(
    distanceBeforeArrival,
    'the drag must stop while the latest message bottom is still in view'
  ).toBeLessThan(LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX);

  await deliverArrival(page, stub, '$touchArrival');
  const distanceAfterArrival = await getDistanceFromBottom(page);
  expect(
    distanceAfterArrival,
    'the view must not snap to the bottom while the finger is down'
  ).toBeGreaterThanOrEqual(distanceBeforeArrival - 1);

  await touch.lift();
  await page.waitForTimeout(SAMPLE_DURATION_MS);
  expect(
    await getDistanceFromBottom(page),
    'the view must not snap to the bottom when the finger lifts'
  ).toBeGreaterThanOrEqual(distanceAfterArrival - 1);
  await expect(page.getByTestId('jump-to-latest-overlay')).toHaveAttribute('data-visible', 'true');
});
