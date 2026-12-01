import { act, renderHook } from '@testing-library/react';
import useRotatingMessage from '../useRotatingMessage';

describe('useRotatingMessage', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0.9);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('returns the first shuffled message immediately', () => {
    const messages = ['Message one', 'Message two', 'Message three'];
    const { result } = renderHook(() => useRotatingMessage(messages, 1000));

    expect(result.current.index).toBe(0);
    expect(result.current.current).toBe('Message one');
  });

  it('advances to the next message after the interval', () => {
    const messages = ['Message one', 'Message two', 'Message three'];
    const { result } = renderHook(() => useRotatingMessage(messages, 1000));

    act(() => {
      jest.advanceTimersByTime(999);
    });
    expect(result.current.current).toBe('Message one');

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.index).toBe(1);
    expect(result.current.current).toBe('Message two');
  });

  it('does not rotate when there is only one message', () => {
    const { result } = renderHook(() => useRotatingMessage(['Only message'], 1000));

    act(() => {
      jest.advanceTimersByTime(10_000);
    });

    expect(result.current.index).toBe(0);
    expect(result.current.current).toBe('Only message');
  });

  it('cleans up interval timers on unmount', () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    const { unmount } = renderHook(() => useRotatingMessage(['Message one', 'Message two'], 1000));

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
  });
});
