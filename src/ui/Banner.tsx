import { Banner as AxBanner } from '@astryxdesign/core/Banner';

export function Banner(props: {
  status: 'info' | 'warning' | 'error' | 'success';
  title: string;
  description?: string;
}) {
  return <AxBanner {...props} />;
}
