import { useEffect } from 'react';
import { useAtomValue } from 'jotai';
import type { CallConnection } from '../../plugins/call/CallConnection';
import { activeCallParticipantSnapshotsAtom } from '../../state/call';
import { useCallMemberships } from '../../hooks/call/useCallMemberships';
import type { CallScreenshareContent } from '../../utils/call';
import { StateEvent } from '../../../types/matrix/room';

type CallScreenshareStatePublisherProps = {
  connection: CallConnection;
};
export function CallScreenshareStatePublisher({ connection }: CallScreenshareStatePublisherProps) {
  const { matrixClient, matrixRoom } = connection;
  const userId = matrixClient.getUserId();
  const deviceId = matrixClient.getDeviceId();
  const memberships = useCallMemberships(matrixRoom);
  const activeCallParticipantSnapshots = useAtomValue(activeCallParticipantSnapshotsAtom);

  const isLocalScreensharing = activeCallParticipantSnapshots.some(
    (participantSnapshot) => participantSnapshot.isLocal && participantSnapshot.isScreensharing
  );
  const ownMembershipCreatedTs = memberships
    .find((membership) => membership.userId === userId && membership.deviceId === deviceId)
    ?.createdTs();

  useEffect(() => {
    if (!isLocalScreensharing || !userId || !deviceId || ownMembershipCreatedTs === undefined) {
      return undefined;
    }

    const publishContent = (content: CallScreenshareContent) => {
      matrixClient
        .sendStateEvent(matrixRoom.roomId, StateEvent.DurnibleCallScreenshare, content, userId)
        .catch((error) =>
          console.error('CallScreenshareStatePublisher: failed to publish screenshare state', error)
        );
    };

    publishContent({ device_id: deviceId, membership_created_ts: ownMembershipCreatedTs });
    return () => publishContent({});
  }, [matrixClient, matrixRoom, userId, deviceId, isLocalScreensharing, ownMembershipCreatedTs]);

  return null;
}
