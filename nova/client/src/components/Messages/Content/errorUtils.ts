import { extractJson, isJson } from '~/utils/json';

export const isTokenBalanceError = (text: string): boolean => {
  const jsonString = extractJson(text);
  if (!isJson(jsonString)) {
    return false;
  }

  const json = JSON.parse(jsonString) as { code?: string; type?: string };
  return (json.code ?? json.type) === 'token_balance';
};
