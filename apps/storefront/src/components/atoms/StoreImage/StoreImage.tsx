import { forwardRef } from 'react';

import { cn } from '@/lib/utils';

type StoreImageProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'width' | 'height'> & {
  src: string | null | undefined;
  alt: string;
  width?: number | string;
  height?: number | string;
  fill?: boolean;
  priority?: boolean;
  unoptimized?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  loader?: unknown;
};

export const StoreImage = forwardRef<HTMLImageElement, StoreImageProps>(function StoreImage(
  {
    src,
    alt,
    width,
    height,
    fill,
    priority,
    unoptimized: _unoptimized,
    quality: _quality,
    placeholder: _placeholder,
    blurDataURL: _blurDataURL,
    loader: _loader,
    className,
    sizes,
    loading,
    ...rest
  },
  ref,
) {
  if (!src) {
    return null;
  }

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      sizes={sizes}
      loading={loading ?? (priority ? 'eager' : 'lazy')}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      className={fill ? cn('absolute inset-0 h-full w-full object-cover', className) : className}
      {...rest}
    />
  );
});

export default StoreImage;
