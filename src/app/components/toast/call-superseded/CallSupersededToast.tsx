import React, { useEffect } from 'react';
import { useAtom } from 'jotai';
import { Icon, Icons, Text } from 'folds';
import { isCallSupersededNoticeVisibleAtom } from '../../../state/call';
import { Toast } from '../Toast';

export const CALL_SUPERSEDED_TOAST_DURATION_MS = 8000;

export function CallSupersededToast() {
  const [isNoticeVisible, setIsNoticeVisible] = useAtom(isCallSupersededNoticeVisibleAtom);

  useEffect(() => {
    if (!isNoticeVisible) return undefined;
    const dismissTimeout = setTimeout(
      () => setIsNoticeVisible(false),
      CALL_SUPERSEDED_TOAST_DURATION_MS
    );
    return () => clearTimeout(dismissTimeout);
  }, [isNoticeVisible, setIsNoticeVisible]);

  if (!isNoticeVisible) return null;

  return (
    <Toast
      icon={<Icon size="200" src={Icons.Phone} />}
      onDismiss={() => setIsNoticeVisible(false)}
      dismissLabel="Dismiss call message"
      data-testid="call-superseded-toast"
    >
      <Text size="T300">You joined this call from another device.</Text>
    </Toast>
  );
}
