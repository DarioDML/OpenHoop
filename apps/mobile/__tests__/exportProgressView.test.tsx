import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ExportRows } from '@/ui/backup/ExportRows';
import { ExportProgress } from '@/ui/backup/ExportProgress';

import { withAppData } from './support/appData';

describe('ExportProgress', () => {
  it('shows nothing while no export runs', async () => {
    await render(withAppData(<ExportProgress />));
    expect(screen.queryByTestId('export-progress')).toBeNull();
  });

  it('shows the step with its percentage and stops the export on request', async () => {
    const cancelExport = jest.fn();
    await render(withAppData(<ExportProgress />, 'en', { exportProgress: { content: 'csv', step: 'tables', fraction: 0.426 }, cancelExport }));
    expect(screen.getByTestId('export-progress-text')).toHaveTextContent('Writing your data · 43%');
    expect(screen.getByTestId('export-progress-bar')).toBeTruthy();
    fireEvent.press(screen.getByTestId('export-cancel'));
    expect(cancelExport).toHaveBeenCalledTimes(1);
  });

  it('speaks Dutch and shows a bar without a percentage for the database copy', async () => {
    await render(withAppData(<ExportProgress />, 'nl', { exportProgress: { content: 'all', step: 'database', fraction: null } }));
    expect(screen.getByTestId('export-progress-text')).toHaveTextContent('Database wordt gekopieerd…');
    expect(screen.getByTestId('export-progress-busy')).toBeTruthy();
    expect(screen.getByText('Export stoppen')).toBeTruthy();
  });

  it('drops the stop button once the export is stopping', async () => {
    await render(withAppData(<ExportProgress />, 'en', { exportProgress: { content: 'all', step: 'stopping', fraction: null } }));
    expect(screen.getByTestId('export-progress-text')).toHaveTextContent('Stopping…');
    expect(screen.queryByTestId('export-cancel')).toBeNull();
  });

  it('keeps the export rows shut while an export started elsewhere runs', async () => {
    const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } };
    await render(withAppData(<SafeAreaProvider initialMetrics={metrics}><ExportRows /></SafeAreaProvider>, 'en', { exportProgress: { content: 'all', step: 'waiting', fraction: null } }));
    expect(screen.getByTestId('export-progress-text')).toHaveTextContent('Getting ready…');
    expect(screen.getByTestId('export-button')).toBeDisabled();
    expect(screen.getByTestId('export-csv')).toBeDisabled();
  });
});
