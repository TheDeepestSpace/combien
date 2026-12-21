import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';

interface EChartProps {
  option: EChartsOption;
  height?: number;
  className?: string;
  onChartClick?: (params: { name?: string; seriesName?: string }) => void;
}

export function EChart({ option, height = 300, className = '', onChartClick }: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    instanceRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    // Disable animation for instant, deterministic rendering & pixel-stable screenshots
    chart.setOption({ animation: false, ...option }, { notMerge: true });
  }, [option]);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || !onChartClick) return;
    const handler = (params: { name?: string; seriesName?: string }) => {
      onChartClick(params);
    };
    chart.on('click', handler);
    return () => {
      chart.off('click', handler);
    };
  }, [onChartClick]);

  return <div ref={containerRef} style={{ height }} className={`w-full ${className}`} />;
}
