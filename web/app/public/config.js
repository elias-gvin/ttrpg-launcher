// Public deployment settings. No secrets. Reload pages to pick up changes.
window.tableConfig = {
  // Optional operator-approved HTTPS endpoints. Put {stream} in each path.
  // Never put credentials here. Requires features.sfu and explicit opt-in.
  sfu: { whip: '', whep: '' },
  // Optional HTTPS project or issue page and plain email address.
  feedback: { url: '', email: '' },
  features: {
    peerSync: true,
    distributedRecording: true,
    boardAnnotations: false,
    adaptiveBitrate: false,
    liveStreamReconfiguration: false,
    sfu: false,
  },
};
