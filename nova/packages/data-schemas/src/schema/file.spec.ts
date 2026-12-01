import mongoose from 'mongoose';
import fileSchema from './file';

it('retains original context upload metadata through schema casting', () => {
  const connection = mongoose.createConnection();
  const File = connection.model('File', fileSchema);
  const originalFile = { filename: 'doc.pdf', bytes: 1024, type: 'application/pdf' };
  const document = new File({
    user: new mongoose.Types.ObjectId(),
    file_id: 'context-file',
    filename: 'doc.pdf',
    filepath: '/uploads/doc.pdf',
    bytes: 42,
    type: 'text/plain',
    metadata: { originalFile },
  });

  expect(document.validateSync()).toBeUndefined();
  expect(document.toObject().metadata?.originalFile).toEqual(originalFile);
  connection.deleteModel('File');
});
