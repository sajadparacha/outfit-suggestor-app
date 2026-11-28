import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WardrobeItem } from '../models/WardrobeModels';

jest.mock('../services/featureFlags', () => ({
  useVirtualTryOnFlag: jest.fn(),
}));

jest.mock('../services/ApiService', () => ({
  __esModule: true,
  default: { getWardrobeItem: jest.fn() },
}));

jest.mock('../virtualTryOn/storage', () => ({
  createBrowserTryOnStore: jest.fn(),
}));

import apiService from '../services/ApiService';
import { useVirtualTryOnFlag } from '../services/featureFlags';
import { createBrowserTryOnStore } from '../virtualTryOn/storage';
import VirtualDressingRoom from './VirtualDressingRoom';

const mockFlag = useVirtualTryOnFlag as jest.Mock;
const mockGetItem = apiService.getWardrobeItem as jest.Mock;
const mockCreateStore = createBrowserTryOnStore as jest.Mock;

const item: WardrobeItem = {
  id: 12,
  category: 'shirt',
  name: 'Linen shirt',
  description: null,
  color: 'white',
  brand: null,
  size: null,
  image_data: null,
  image_thumbnail: null,
  tags: null,
  condition: null,
  wear_count: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const renderRoom = (
  path = '/try-on',
  props: { isAuthenticated: boolean; accountId: number | null } = {
    isAuthenticated: true,
    accountId: 7,
  }
) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <VirtualDressingRoom {...props} />
    </MemoryRouter>
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockCreateStore.mockReturnValue({ purgeAccount: jest.fn().mockResolvedValue(undefined) });
});

describe('VirtualDressingRoom', () => {
  it('renders nothing operational and loads no data when the flag is off', () => {
    mockFlag.mockReturnValue({ enabled: false, checking: false });
    renderRoom('/try-on?shirt=12');
    expect(screen.getByTestId('try-on-disabled')).toBeInTheDocument();
    expect(mockGetItem).not.toHaveBeenCalled();
  });

  it('requires an authenticated account', () => {
    mockFlag.mockReturnValue({ enabled: true, checking: false });
    renderRoom('/try-on?shirt=12', { isAuthenticated: false, accountId: null });
    expect(screen.getByTestId('try-on-auth-required')).toBeInTheDocument();
    expect(mockGetItem).not.toHaveBeenCalled();
  });

  it('loads only the wardrobe items referenced in the deep link', async () => {
    mockFlag.mockReturnValue({ enabled: true, checking: false });
    mockGetItem.mockResolvedValue(item);
    renderRoom('/try-on?shirt=12&trouser=13');

    expect(screen.getByTestId('try-on-room')).toBeInTheDocument();
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledTimes(2));
    expect(mockGetItem).toHaveBeenCalledWith(12);
    expect(mockGetItem).toHaveBeenCalledWith(13);
  });

  it('ignores malformed deep-link ids instead of fetching', async () => {
    mockFlag.mockReturnValue({ enabled: true, checking: false });
    renderRoom('/try-on?shirt=not-a-number');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockGetItem).not.toHaveBeenCalled();
  });

  it('states that photos stay on the device and can be deleted', async () => {
    const purgeAccount = jest.fn().mockResolvedValue(undefined);
    mockCreateStore.mockReturnValue({ purgeAccount });
    mockFlag.mockReturnValue({ enabled: true, checking: false });
    mockGetItem.mockResolvedValue(item);
    renderRoom('/try-on?shirt=12');

    expect(screen.getByText(/stay on this device/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('try-on-delete'));
    await waitFor(() => expect(purgeAccount).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('try-on-deleted')).toBeInTheDocument();
  });
});
