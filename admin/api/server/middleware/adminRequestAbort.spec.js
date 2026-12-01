const { EventEmitter } = require('events');
const attachAdminRequestAbortSignal = require('./adminRequestAbort');

describe('attachAdminRequestAbortSignal', () => {
  it('aborts downstream work when the client disconnects before the response finishes', () => {
    const req = {};
    const res = new EventEmitter();
    res.writableEnded = false;
    const next = jest.fn();

    attachAdminRequestAbortSignal(req, res, next);
    res.emit('close');

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.adminRequestSignal.aborted).toBe(true);
  });

  it('removes the disconnect listener after a completed response', () => {
    const req = {};
    const res = new EventEmitter();
    res.writableEnded = false;

    attachAdminRequestAbortSignal(req, res, jest.fn());
    res.emit('finish');
    res.emit('close');

    expect(req.adminRequestSignal.aborted).toBe(false);
  });
});
