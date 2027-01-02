import type { SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** 外层容器样式（用于控制宽度与布局） */
  wrapperClassName?: string;
}

/** 统一样式的下拉选择框：箭头叠在选择框右缘，不跟容器宽度错位 */
export function SelectField({ wrapperClassName = 'inline-grid', className = '', children, ...rest }: SelectFieldProps) {
  const layout = /\bblock\b|\bw-full\b/.test(wrapperClassName) ? 'grid' : 'inline-grid';
  return (
    <span className={`relative ${layout} min-w-0 ${wrapperClassName}`}>
      <select {...rest} className={`col-start-1 row-start-1 w-full appearance-none pr-8 ${className}`}>
        {children}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none col-start-1 row-start-1 mr-2.5 self-center justify-self-end text-muted"
        aria-hidden="true"
      />
    </span>
  );
}
