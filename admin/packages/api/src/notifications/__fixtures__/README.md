# Notification upload fixture

`demo.mp4` is the synthetic silent video fixture used by Nova's media-route tests.
It contains no user content. The upload-boundary regression appends an MP4 free box
and pads a disposable copy to 100 MiB, then checks acceptance at the limit and
rejection one byte above it. No large test file is committed.
