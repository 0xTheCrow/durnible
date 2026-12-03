import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  seedSession,
  seedSettings,
  stubHomeserver,
  textEvent,
  historyEvent,
  liveMessageEvent,
  reactionEvent,
  TEST_ROOM_ID,
} from './fixtures/homeserver';
import { PAGINATION_LIMIT } from '../src/app/features/room/timeline/timelineState';
import { LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX } from '../src/app/features/room/timeline/hooks/useScrollController';
import { LATEST_MESSAGE_BOTTOM_TOLERANCE_PX } from '../src/app/features/room/timeline/hooks/useIsLatestMessageBottomVisible';

const roomPath = `/home/${encodeURIComponent(TEST_ROOM_ID)}/`;

const FILLER_COUNT = PAGINATION_LIMIT + 40;
const SCROLL_UP_PX = 1200;
const MIN_DISPLACEMENT_PX = 400;
const LIVE_EDGE_TOLERANCE_PX = 40;
const STUCK_TO_BOTTOM_PX = 8;
const SAMPLE_DURATION_MS = 2000;
const BOOT_TIMEOUT_MS = 20000;

const NEWEST_EVENT_ID = `$filler${FILLER_COUNT - 1}`;
const OLDER_VISIBLE_EVENT_ID = `$filler${FILLER_COUNT - 6}`;

const timelineScrollSelector = '[data-testid="timeline-scroll"]';

const getDistanceFromBottom = (page: Page): Promise<number> =>
  page.evaluate((selector) => {
    const scrollElement = document.querySelector(selector) as HTMLElement;
    return scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
  }, timelineScrollSelector);

const startSamplingDistanceFromBottom = (page: Page, durationMs: number = SAMPLE_DURATION_MS) =>
  page.evaluate(
    ([selector, duration]) => {
      const scrollElement = document.querySelector(selector as string) as HTMLElement;
      const samples: number[] = [];
      (window as unknown as { __timelineScrollSamples: number[] }).__timelineScrollSamples =
        samples;
      const startedAt = performance.now();
      const sample = () => {
        samples.push(
          scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight
        );
        if (performance.now() - startedAt < (duration as number)) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    },
    [timelineScrollSelector, durationMs] as const
  );

const collectSamples = (page: Page): Promise<number[]> =>
  page.evaluate(
    () => (window as unknown as { __timelineScrollSamples: number[] }).__timelineScrollSamples
  );

const getTopVisibleEventId = (page: Page): Promise<string> =>
  page.evaluate((selector) => {
    const scrollElement = document.querySelector(selector) as HTMLElement;
    const scrollTop = scrollElement.getBoundingClientRect().top;
    const rows = Array.from(scrollElement.querySelectorAll('[data-message-id]')) as HTMLElement[];
    const firstVisible = rows.find((row) => row.getBoundingClientRect().bottom > scrollTop);
    return firstVisible?.getAttribute('data-message-id') ?? '';
  }, timelineScrollSelector);

const indexOfFiller = (eventId: string): number => Number(eventId.replace('$filler', ''));

const openRoomAtLatestMessage = async (page: Page) => {
  await page.goto(roomPath);
  await expect(page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`)).toBeVisible({
    timeout: BOOT_TIMEOUT_MS,
  });
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
};

const openRoomScrolledUp = async (page: Page) => {
  await page.goto(roomPath);
  await expect(page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`)).toBeVisible({
    timeout: BOOT_TIMEOUT_MS,
  });
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(LIVE_EDGE_TOLERANCE_PX);

  await page.locator(timelineScrollSelector).hover();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -SCROLL_UP_PX);
      return getDistanceFromBottom(page);
    })
    .toBeGreaterThan(MIN_DISPLACEMENT_PX);

  return getDistanceFromBottom(page);
};

test('holds the scroll position when a live message arrives while scrolled up', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  const distanceBeforeArrival = await openRoomScrolledUp(page);
  await startSamplingDistanceFromBottom(page);
  stub.pushTimeline([liveMessageEvent('$arrived', 'arrived while scrolled up')]);
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  const samples = await collectSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  expect(Math.min(...samples)).toBeGreaterThan(distanceBeforeArrival / 2);
});

test('keeps rendering live messages after a limited sync arrives while scrolled up', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  stub.pushTimeline([liveMessageEvent('$arrived', 'arrived after a gap')], { isLimited: true });
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  await page.locator(timelineScrollSelector).hover();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, SCROLL_UP_PX);
      return getDistanceFromBottom(page);
    })
    .toBeLessThan(LIVE_EDGE_TOLERANCE_PX);

  await expect(page.locator('[data-message-id="$arrived"]')).toBeVisible();
});

test('holds the scroll position when a limited sync arrives while scrolled up', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  const distanceBeforeArrival = await openRoomScrolledUp(page);
  await startSamplingDistanceFromBottom(page);
  stub.pushTimeline([liveMessageEvent('$arrived', 'arrived after a gap')], { isLimited: true });
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  const samples = await collectSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  expect(Math.min(...samples)).toBeGreaterThan(distanceBeforeArrival / 2);
});

test('jumping to latest lands on the bottom of the timeline', async ({ context, page }) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  await page.getByTestId('jump-to-latest-button').click();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

const GROWTH_PX = 300;
const TRAILING_SPACE_PX = 24;

const growNewestMessage = (page: Page) =>
  page.evaluate(
    ([eventId, growthPx]) => {
      const styleElement = document.createElement('style');
      styleElement.textContent = `[data-message-id="${eventId}"] { padding-bottom: ${growthPx}px; }`;
      document.head.appendChild(styleElement);
    },
    [NEWEST_EVENT_ID, GROWTH_PX] as const
  );

const growEveryMessageOnNextRender = (page: Page) =>
  page.evaluate((growthPx) => {
    const scrollElement = document.querySelector('[data-testid="timeline-scroll"]') as HTMLElement;
    const observer = new MutationObserver(() => {
      observer.disconnect();
      const styleElement = document.createElement('style');
      styleElement.textContent = `[data-message-id] { padding-bottom: ${growthPx}px; }`;
      document.head.appendChild(styleElement);
    });
    observer.observe(scrollElement, { childList: true, subtree: true });
  }, 12);

const renderBelowLatestMessage = (page: Page) =>
  page.evaluate((heightPx) => {
    const styleElement = document.createElement('style');
    styleElement.textContent = `[data-testid="latest-message-bottom"] { display: block; margin-bottom: ${heightPx}px; }`;
    document.head.appendChild(styleElement);
  }, GROWTH_PX);

const getLatestMessageBottomOffsetFromViewport = (page: Page): Promise<number> =>
  page.evaluate((selector) => {
    const scrollElement = document.querySelector(selector) as HTMLElement;
    const anchorElement = scrollElement.querySelector(
      '[data-testid="latest-message-bottom"]'
    ) as HTMLElement;
    return (
      scrollElement.getBoundingClientRect().bottom - anchorElement.getBoundingClientRect().bottom
    );
  }, timelineScrollSelector);

test('lands on the bottom when the newest message grows right after jumping to latest', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  await page.getByTestId('jump-to-latest-button').click();
  await growNewestMessage(page);
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('stays on the bottom when the newest message grows after jumping to latest settles', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  await page.getByTestId('jump-to-latest-button').click();
  await page.waitForTimeout(SAMPLE_DURATION_MS);
  await growNewestMessage(page);
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('lands on the bottom when the swapped-in window grows before the observers report', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  await growEveryMessageOnNextRender(page);
  await page.getByTestId('jump-to-latest-button').click();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('rests the newest message on the viewport bottom when content renders below it', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomScrolledUp(page);
  await renderBelowLatestMessage(page);
  await page.getByTestId('jump-to-latest-button').click();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getLatestMessageBottomOffsetFromViewport(page)).toBeLessThan(TRAILING_SPACE_PX + 4);
});

test('stays at the newest message when a first reaction lands on it', async ({ context, page }) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  stub.pushTimeline([reactionEvent('$reaction', NEWEST_EVENT_ID, '👍')]);
  await expect(
    page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`).getByText('👍')
  ).toBeVisible();

  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('stays at the newest message when a first reaction lands on an older message', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  stub.pushTimeline([reactionEvent('$reaction', OLDER_VISIBLE_EVENT_ID, '👍')]);
  await expect(
    page.locator(`[data-message-id="${OLDER_VISIBLE_EVENT_ID}"]`).getByText('👍')
  ).toBeVisible();

  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

const LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX =
  TRAILING_SPACE_PX + LATEST_MESSAGE_BOTTOM_TOLERANCE_PX;
const SMALL_SCROLL_UP_PX = Math.round(
  (LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX + LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX) / 2
);

test('stays at the newest message when a first reaction lands after a small scroll up and back', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  await page.locator(timelineScrollSelector).hover();
  await page.mouse.wheel(0, -SMALL_SCROLL_UP_PX);
  await expect
    .poll(() => getDistanceFromBottom(page))
    .toBeGreaterThan(LATEST_MESSAGE_BOTTOM_RELEASE_THRESHOLD_PX);
  expect(
    await getDistanceFromBottom(page),
    'the scroll up must stop while the latest message bottom is still in view'
  ).toBeLessThan(LATEST_MESSAGE_BOTTOM_HIDDEN_DISTANCE_PX);

  await page.mouse.wheel(0, SCROLL_UP_PX);
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);

  stub.pushTimeline([reactionEvent('$reaction', NEWEST_EVENT_ID, '👍')]);
  await expect(
    page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`).getByText('👍')
  ).toBeVisible();

  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('stays at the newest message when a first reaction lands after cancelling an edit', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  const newestMessage = page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`);
  await newestMessage.hover();
  await newestMessage.getByTestId('message-edit-btn').click();
  await page.getByTestId('message-editor-cancel').click();
  await expect(page.getByTestId('message-editor-cancel')).toHaveCount(0);
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);

  stub.pushTimeline([reactionEvent('$reaction', NEWEST_EVENT_ID, '👍')]);
  await expect(newestMessage.getByText('👍')).toBeVisible();

  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

const sendMessage = async (page: Page, body: string) => {
  const editor = page.getByTestId('editor');
  await editor.click();
  await editor.pressSequentially(body);
  await page.keyboard.press('Enter');
};

test('follows the sent message when posting from the bottom of the timeline', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
    echoSentEvents: true,
  });

  await openRoomAtLatestMessage(page);
  await sendMessage(page, 'own send from the bottom');
  await expect(page.getByText('own send from the bottom')).toBeVisible();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('holds the scroll position when posting while scrolled up', async ({ context, page }) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
    echoSentEvents: true,
  });

  const distanceBeforeSend = await openRoomScrolledUp(page);
  await startSamplingDistanceFromBottom(page);
  await sendMessage(page, 'own send while scrolled up');
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  const samples = await collectSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  expect(Math.min(...samples)).toBeGreaterThan(distanceBeforeSend / 2);
});

test('does not drift into older messages when posting near the bottom', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
    echoSentEvents: true,
  });

  await openRoomAtLatestMessage(page);
  const oldestVisibleBeforeSend = await getTopVisibleEventId(page);

  await sendMessage(page, 'own send near the bottom');
  await expect(page.getByText('own send near the bottom')).toBeVisible();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  const oldestVisibleAfterSend = await getTopVisibleEventId(page);
  expect(indexOfFiller(oldestVisibleAfterSend)).toBeGreaterThanOrEqual(
    indexOfFiller(oldestVisibleBeforeSend)
  );
});

const blurTimelineWindow = async (page: Page) => {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
    window.dispatchEvent(new Event('blur'));
  });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
};

test('follows an arriving message while unfocused when unfocusedAutoScroll is on', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await seedSettings(page, { unfocusedAutoScroll: true });
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  await blurTimelineWindow(page);

  stub.pushTimeline([liveMessageEvent('$arrived', 'arrived while unfocused')]);
  await expect(page.locator('[data-message-id="$arrived"]')).toBeVisible();

  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(STUCK_TO_BOTTOM_PX);
});

test('holds position for an arriving message while unfocused when unfocusedAutoScroll is off', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await seedSettings(page, { unfocusedAutoScroll: false });
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await openRoomAtLatestMessage(page);
  await blurTimelineWindow(page);

  stub.pushTimeline([liveMessageEvent('$arrived', 'arrived while unfocused')]);
  await expect(page.locator('[data-message-id="$arrived"]')).toBeVisible();
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  expect(await getDistanceFromBottom(page)).toBeGreaterThan(STUCK_TO_BOTTOM_PX);
});

const SMALL_ROOM_FILLER_COUNT = 25;
const HISTORY_PAGE_COUNT = 20;
const HISTORY_DELAY_MS = 1000;
const SMALL_ROOM_NEWEST_EVENT_ID = `$filler${SMALL_ROOM_FILLER_COUNT - 1}`;

test('does not jump to the newest message while a delayed backward page is loading', async ({
  context,
  page,
}) => {
  await seedSession(context);
  const stub = await stubHomeserver(page, {
    timelineEvents: Array.from({ length: SMALL_ROOM_FILLER_COUNT }, (_unused, index) =>
      textEvent(index)
    ),
    historyEvents: Array.from({ length: HISTORY_PAGE_COUNT }, (_unused, index) =>
      historyEvent(index)
    ),
    historyDelayMs: HISTORY_DELAY_MS,
  });

  await page.goto(roomPath);
  await expect(page.locator(`[data-message-id="${SMALL_ROOM_NEWEST_EVENT_ID}"]`)).toBeVisible({
    timeout: BOOT_TIMEOUT_MS,
  });

  await page.locator(timelineScrollSelector).hover();
  for (let step = 0; step < 8; step += 1) {
    await page.mouse.wheel(0, -SCROLL_UP_PX);
    await page.waitForTimeout(100);
  }
  await stub.historyRequested;

  await startSamplingDistanceFromBottom(page, HISTORY_DELAY_MS + SAMPLE_DURATION_MS);
  await page.waitForTimeout(HISTORY_DELAY_MS + SAMPLE_DURATION_MS);

  await expect(page.locator('[data-message-id="$history0"]')).toBeVisible();
  const samples = await collectSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  expect(Math.min(...samples)).toBeGreaterThan(STUCK_TO_BOTTOM_PX);
});

test('does not jump to the newest message while scrolling down through older pages', async ({
  context,
  page,
}) => {
  await seedSession(context);
  await stubHomeserver(page, {
    timelineEvents: Array.from({ length: FILLER_COUNT }, (_unused, index) => textEvent(index)),
  });

  await page.goto(roomPath);
  await expect(page.locator(`[data-message-id="${NEWEST_EVENT_ID}"]`)).toBeVisible({
    timeout: BOOT_TIMEOUT_MS,
  });
  await expect.poll(() => getDistanceFromBottom(page)).toBeLessThan(LIVE_EDGE_TOLERANCE_PX);

  await page.locator(timelineScrollSelector).hover();
  for (let step = 0; step < 4; step += 1) {
    await page.mouse.wheel(0, -SCROLL_UP_PX);
    await page.waitForTimeout(150);
  }
  const distanceDeepInHistory = await getDistanceFromBottom(page);
  expect(distanceDeepInHistory).toBeGreaterThan(MIN_DISPLACEMENT_PX * 2);

  await startSamplingDistanceFromBottom(page);
  await page.mouse.wheel(0, SCROLL_UP_PX);
  await page.waitForTimeout(SAMPLE_DURATION_MS);

  const samples = await collectSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  expect(Math.min(...samples)).toBeGreaterThan(distanceDeepInHistory / 2);
});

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

test.describe('touch scrolling', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'touch input is dispatched through the Chromium DevTools protocol'
  );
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
    await expect(page.getByTestId('jump-to-latest-overlay')).toHaveAttribute(
      'data-visible',
      'true'
    );
  });
});
