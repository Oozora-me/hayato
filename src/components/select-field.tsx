import type { SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** 外层容器样式（用于控制宽度与布局） */
  wrapperClassName?: string;
}

/** 统一样式的下拉选择框：隐藏原生箭头，使用统一的 ChevronDown 图标与位置 */
export function SelectField({ wrapperClassName = 'inline-flex items-center', className = '', children, ...rest }: SelectFieldProps) {
  return (
    <span className={`relative ${wrapperClassName}`}>
      <select {...rest} className={`appearance-none ${className}`}>
        {children}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
    </span>
  );
}
