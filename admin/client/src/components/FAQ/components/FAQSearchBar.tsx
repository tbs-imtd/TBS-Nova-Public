import { Search } from 'lucide-react';
import { Input } from '@librechat/client';

export default function FAQSearchBar({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
        <Search className="h-4 w-4 text-text-secondary" aria-hidden="true" />
      </div>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 rounded-lg border-border-light bg-surface-secondary pl-10 text-sm text-text-primary placeholder:text-text-secondary focus:border-border-medium focus:ring-1 focus:ring-border-medium"
      />
    </div>
  );
}
