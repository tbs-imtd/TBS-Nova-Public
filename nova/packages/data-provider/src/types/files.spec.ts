import {
  PublishArtifactToolResultStatus,
  parsePublishArtifactToolResult,
  serializePublishArtifactToolResult,
} from './files';

describe('publish artifact tool result', () => {
  it('round-trips a successful publication result', () => {
    const output = serializePublishArtifactToolResult({
      status: PublishArtifactToolResultStatus.success,
      requested: 1,
      published: 1,
      missing: 0,
      incomplete: 0,
      temporary: 0,
      message: 'Published deliverables:\n- /mnt/data/report.xlsx',
    });

    expect(parsePublishArtifactToolResult(output)).toEqual({
      type: 'nova.publish_artifact.result',
      status: 'success',
      requested: 1,
      published: 1,
      missing: 0,
      incomplete: 0,
      temporary: 0,
      message: 'Published deliverables:\n- /mnt/data/report.xlsx',
    });
  });

  it('rejects ordinary and malformed tool output', () => {
    expect(parsePublishArtifactToolResult('Published deliverables:')).toBeNull();
    expect(
      parsePublishArtifactToolResult('{"type":"nova.publish_artifact.result","status":"success"}'),
    ).toBeNull();
  });
});
