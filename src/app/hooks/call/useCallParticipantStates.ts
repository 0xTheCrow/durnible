import { useAtomValue } from 'jotai';
import type { Room } from 'matrix-js-sdk';
import { activeCallParticipantSnapshotsAtom, isCallDeafenedAtom } from '../../state/call';
import {
  findCallParticipantUserId,
  getActiveCallParticipantIds,
  getScreensharingUserIds,
} from '../../utils/call';
import { StateEvent } from '../../../types/matrix/room';
import { useStateEvents } from '../events/useStateEvents';
import { useCallMemberships } from './useCallMemberships';

export type CallParticipantAudioState = 'active' | 'muted' | 'deafened';

export type CallParticipantState = {
  audioState?: CallParticipantAudioState;
  isScreensharing: boolean;
  isScreenshareAudioEnabled: boolean;
};

export type CallParticipantStates = {
  participantIds: string[];
  participantStates: Map<string, CallParticipantState>;
};

export const useCallParticipantStates = (room: Room): CallParticipantStates => {
  const isDeafened = useAtomValue(isCallDeafenedAtom);
  const memberships = useCallMemberships(room);
  const activeCallParticipantSnapshots = useAtomValue(activeCallParticipantSnapshotsAtom);
  const screenshareEvents = useStateEvents(room, StateEvent.DurnibleCallScreenshare);

  const participantIds = getActiveCallParticipantIds(memberships);
  const screensharingUserIds = getScreensharingUserIds(screenshareEvents, memberships);

  const participantStates = new Map<string, CallParticipantState>();
  participantIds.forEach((userId) => {
    participantStates.set(userId, {
      isScreensharing: screensharingUserIds.has(userId),
      isScreenshareAudioEnabled: false,
    });
  });

  activeCallParticipantSnapshots.forEach((participantSnapshot) => {
    const userId = findCallParticipantUserId(participantSnapshot.identity, memberships);
    if (!userId) return;

    const getAudioState = (): CallParticipantAudioState => {
      if (participantSnapshot.isLocal && isDeafened) return 'deafened';
      return participantSnapshot.isMicrophoneMuted ? 'muted' : 'active';
    };

    participantStates.set(userId, {
      audioState: getAudioState(),
      isScreensharing: participantSnapshot.isScreensharing,
      isScreenshareAudioEnabled: participantSnapshot.isScreenshareAudioEnabled,
    });
  });

  return { participantIds, participantStates };
};
