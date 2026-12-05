import React, { useEffect } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import type { Participant } from 'livekit-client';
import { ConnectionState, DisconnectReason, RoomEvent } from 'livekit-client';
import { MatrixRTCSessionEvent } from 'matrix-js-sdk/lib/matrixrtc';
import { callStateAtom, isCallSupersededNoticeVisibleAtom } from '../../state/call';
import { checkIsCallDeviceSuperseded } from '../../utils/call';
import { useCallActions } from './CallProvider';
import type { CallState } from '../../state/call';
import { LEAVE_MEMBERSHIP_TIMEOUT_MS } from '../../plugins/call/CallConnection';
import { setAudioSessionType } from '../../plugins/call/audioSession';
import {
  applyCallAudioOutputDevice,
  closeCallPlaybackAudioContexts,
} from '../../plugins/call/playbackAudioContexts';
import { useSetting } from '../../state/hooks/settings';
import { settingsAtom } from '../../state/settings';
import { useActiveCallParticipantSnapshotsStore } from '../../hooks/call/useActiveCallParticipantSnapshotsStore';
import { CallAudioRenderer } from './CallAudioRenderer';
import { CallMicrophoneGate } from './CallMicrophoneGate';
import { CallScreenshareStatePublisher } from './CallScreenshareStatePublisher';

export function CallEngineMount() {
  const [callState, setCallState] = useAtom(callStateAtom);
  const connection =
    callState.status === 'connected' || callState.status === 'reconnecting'
      ? callState.connection
      : undefined;
  const [preferredAudioOutputDeviceId] = useSetting(settingsAtom, 'preferredAudioOutputDeviceId');
  const setIsCallSupersededNoticeVisible = useSetAtom(isCallSupersededNoticeVisibleAtom);
  const { endCall } = useCallActions();

  useActiveCallParticipantSnapshotsStore(connection?.livekitRoom);

  useEffect(() => {
    if (!connection) return undefined;
    setAudioSessionType('play-and-record');
    return () => {
      setAudioSessionType('auto');
      closeCallPlaybackAudioContexts(connection.playbackAudioContexts);
    };
  }, [connection]);

  useEffect(() => {
    if (!connection || !preferredAudioOutputDeviceId) return;
    applyCallAudioOutputDevice(
      connection.livekitRoom,
      connection.playbackAudioContexts,
      preferredAudioOutputDeviceId
    ).catch((error) => console.error('CallEngineMount: failed to apply audio output', error));
  }, [connection, preferredAudioOutputDeviceId]);

  useEffect(() => {
    if (!connection) return undefined;
    const { livekitRoom, rtcSession, keyProvider } = connection;

    const handleReconnecting = () => {
      setCallState({ status: 'reconnecting', roomId: connection.matrixRoom.roomId, connection });
    };
    const handleReconnected = () => {
      setCallState({ status: 'connected', roomId: connection.matrixRoom.roomId, connection });
    };
    const handleDisconnected = (reason?: DisconnectReason) => {
      keyProvider?.clearRtcSession();
      if (reason !== DisconnectReason.CLIENT_INITIATED && rtcSession.isJoined()) {
        rtcSession
          .leaveRoomSession(LEAVE_MEMBERSHIP_TIMEOUT_MS)
          .catch((error) => console.error('CallEngineMount: failed to leave rtc session', error));
      }
      setCallState({ status: 'idle' });
    };
    const handleEncryptionError = (error: Error, participant?: Participant) => {
      console.error('CallEngineMount: call media encryption error', {
        error,
        participantIdentity: participant?.identity,
        isRoomE2EEEnabled: livekitRoom.isE2EEEnabled,
      });
    };

    livekitRoom.on(RoomEvent.Reconnecting, handleReconnecting);
    livekitRoom.on(RoomEvent.Reconnected, handleReconnected);
    livekitRoom.on(RoomEvent.Disconnected, handleDisconnected);
    livekitRoom.on(RoomEvent.EncryptionError, handleEncryptionError);
    if (livekitRoom.state === ConnectionState.Disconnected) handleDisconnected();
    return () => {
      livekitRoom.off(RoomEvent.Reconnecting, handleReconnecting);
      livekitRoom.off(RoomEvent.Reconnected, handleReconnected);
      livekitRoom.off(RoomEvent.Disconnected, handleDisconnected);
      livekitRoom.off(RoomEvent.EncryptionError, handleEncryptionError);
    };
  }, [connection, setCallState]);

  useEffect(() => {
    if (!connection) return undefined;
    const { matrixClient, rtcSession } = connection;
    const userId = matrixClient.getUserId();
    const deviceId = matrixClient.getDeviceId();
    if (!userId || !deviceId) return undefined;

    let isLeavingSupersededCall = false;
    const leaveIfSuperseded = () => {
      if (isLeavingSupersededCall) return;
      if (!checkIsCallDeviceSuperseded(rtcSession.memberships, userId, deviceId)) return;
      isLeavingSupersededCall = true;
      setIsCallSupersededNoticeVisible(true);
      endCall().catch((error) =>
        console.error('CallEngineMount: failed to leave superseded call', error)
      );
    };

    rtcSession.on(MatrixRTCSessionEvent.MembershipsChanged, leaveIfSuperseded);
    leaveIfSuperseded();
    return () => {
      rtcSession.off(MatrixRTCSessionEvent.MembershipsChanged, leaveIfSuperseded);
    };
  }, [connection, endCall, setIsCallSupersededNoticeVisible]);

  return (
    <>
      <CallAudioRenderer />
      <CallMicrophoneGate />
      {connection && <CallScreenshareStatePublisher connection={connection} />}
    </>
  );
}

export type { CallState };
