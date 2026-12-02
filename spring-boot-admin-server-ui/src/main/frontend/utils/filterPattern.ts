import { escapeRegExp } from 'lodash-es';

export const filterPattern = (query: string): RegExp => {
  try {
    return new RegExp(query, 'i');
  } catch {
    return new RegExp(escapeRegExp(query), 'i');
  }
};
