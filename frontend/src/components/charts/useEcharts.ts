import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import type { EChartsOption } from 'echarts';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import {
  AxisPointerComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { LabelLayout } from 'echarts/features';
import { CanvasRenderer } from 'echarts/renderers';

import { useTheme } from '../../theme/ThemeContext';

// Enregistrement ciblé : seuls les types de graphiques et composants
// réellement utilisés par l'application sont embarqués dans le bundle
// (barres, courbes, camemberts ; grille, légende, infobulle, axes).
echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  AxisPointerComponent,
  LabelLayout,
  CanvasRenderer,
]);

/**
 * Palette ÉchéancierPro pour les graphiques (nouvelle charte) :
 * sans dégradé, couleurs sobres.
 */
export const CHART_COLORS = {
  orange: '#F47B20',
  orangeSoft: '#FF9A45',
  ink: '#171717',
  gray: '#525252',
  grayLight: '#737373',
  success: '#16A34A',
  danger: '#DC2626',
  warning: '#F47B20',
  info: '#2563EB',
  neutral: '#E5E7EB',
  /** Séries multiples (graphiques à plusieurs courbes/bars). */
  series: ['#F47B20', '#2563EB', '#16A34A', '#737373', '#FF9A45'],
} as const;

/** Renvoie les couleurs de texte/grille selon le mode clair/sombre. */
export function useChartPalette() {
  const { mode } = useTheme();
  const dark = mode === 'dark';

  return useMemo(
    () => ({
      dark,
      text: dark ? '#9FB0C9' : '#525252',
      axisLine: dark ? '#24365C' : '#E5E7EB',
      splitLine: dark ? '#1F3355' : '#F0F1F3',
      tooltipBg: dark ? '#142747' : '#FFFFFF',
      tooltipText: dark ? '#E8EDF5' : '#171717',
      tooltipBorder: dark ? '#24365C' : '#E5E7EB',
    }),
    [dark],
  );
}

/**
 * Hook React pour Apache ECharts :
 * initialise l'instance dès que le conteneur est monté (référence
 * callback — l'élément peut apparaître après un état de chargement),
 * la redimensionne avec la fenêtre, applique les options et la
 * libère au démontage.
 *
 * Usage :
 * ```tsx
 * const { ref, setOption } = useEcharts();
 * useEffect(() => { setOption(option); }, [option, setOption]);
 * return <div ref={ref} className="h-64" />;
 * ```
 */
export function useEcharts(initialOption?: EChartsOption) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const optionRef = useRef<EChartsOption | undefined>(initialOption);

  // Création / destruction de l'instance selon le conteneur monté.
  useEffect(() => {
    if (!container) return;

    const chart = echarts.init(container);
    chartRef.current = chart;
    if (optionRef.current) chart.setOption(optionRef.current);

    // ResizeObserver : le graphique suit la largeur réelle de son
    // conteneur (fenêtre, tiroir latéral, grille responsive) sans
    // dépendre d'un événement window.resize.
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [container]);

  /** Applique de nouvelles options (remplacement complet). */
  function setOption(option: EChartsOption) {
    optionRef.current = option;
    chartRef.current?.setOption(option, { notMerge: true });
  }

  return { ref: setContainer, setOption, chart: chartRef };
}
