import { atom } from 'recoil';
const knowledgeBasesState = atom<any[]>({
  key: 'knowledgeBasesState',
  default: [],
});

export default knowledgeBasesState;
