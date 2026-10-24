// LiveKit for the widget's voice calls (Stage 12.2), in its own bundle: pages that only
// chat never download it. widget.js loads it when the dealership offers calls.
import { Room, RoomEvent, Track, createAudioAnalyser } from 'livekit-client';

window.__dealershipLiveKit = { Room, RoomEvent, Track, createAudioAnalyser };
