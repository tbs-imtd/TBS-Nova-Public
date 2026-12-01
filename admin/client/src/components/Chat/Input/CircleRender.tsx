import { Circle, LoaderCircle } from 'lucide-react';

type CircleRenderProps = {
  rmsLevel: number;
  isCameraOn: boolean;
  state?: string;
};

const CircleRender = ({ rmsLevel, isCameraOn, state }: CircleRenderProps) => {
  const baseScale = isCameraOn ? 0.5 : 1;
  const scaleMultiplier =
    rmsLevel > 0.08
      ? 1.8
      : rmsLevel > 0.07
        ? 1.6
        : rmsLevel > 0.05
          ? 1.4
          : rmsLevel > 0.01
            ? 1.2
            : 1;

  const transformScale = baseScale * scaleMultiplier;

  if (state?.toLowerCase() === 'thinking') {
    return <LoaderCircle className="h-64 w-64 animate-spin text-text-secondary" aria-hidden />;
  }

  return (
    <div className="smooth-transition" style={{ transform: `scale(${transformScale})` }}>
      <Circle className="h-64 w-64 text-text-secondary" aria-hidden />
    </div>
  );
};

export default CircleRender;
