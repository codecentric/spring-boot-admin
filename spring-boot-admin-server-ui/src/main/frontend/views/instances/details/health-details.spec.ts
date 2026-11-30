import userEvent from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it } from 'vitest';

import Instance from '@/services/instance';
import { render } from '@/test-utils';
import HealthDetails from '@/views/instances/details/health-details.vue';

describe('HealthDetails', () => {
  const mockInstance = {
    id: 'test-instance-123',
  } as Instance;

  describe('Health .details', () => {
    beforeEach(() => {
      // Clear localStorage and set all details to expanded for these tests
      localStorage.clear();
      // These tests expect details to be visible by default
      // We need to set localStorage for all health components that will be rendered
      const componentsToExpand = [
        'clientConfigServer',
        'db',
        'discoveryComposite',
        'discoveryClient',
        'diskSpace',
        'diskSpace2',
        'ssl',
        'Name',
      ];
      componentsToExpand.forEach((name) => {
        localStorage.setItem(
          `de.codecentric.spring-boot-admin.health-details.${name}.test-instance-123.collapsed`,
          'false',
        );
      });

      const healthMock = {
        status: 'UP',
        details: {
          clientConfigServer: {
            status: 'UNKNOWN',
            details: { error: 'no property sources located' },
          },
          db: {
            status: 'UP',
            details: {
              database: 'HSQL Database Engine',
              validationQuery: 'isValid()',
            },
          },
          discoveryComposite: {
            description: 'Discovery Client not initialized',
            status: 'UNKNOWN',
            details: {
              discoveryClient: {
                description: 'Discovery Client not initialized',
                status: 'DOWN',
              },
            },
          },
          diskSpace: {
            status: 'UP',
            details: {
              total: 994662584320,
              free: 300063879168,
              threshold: 10485760,
              exists: true,
            },
          },
          diskSpace2: {
            status: 'UP',
            details: {
              total: 1024,
              free: 2048,
              threshold: 4096,
              exists: false,
            },
          },
          ssl: {
            status: 'UP',
            details: {
              validChains: JSON.parse(
                '[{"status": "VALID", "chain": [{"subject": "CN=example.com, OU=IT, O=Example Corp, L=San Francisco, ST=CA, C=US", "issuer": "CN=R3, O=Let\'s Encrypt, C=US"}]}]',
              ),
            },
          },
        },
      };

      render(HealthDetails, {
        props: {
          name: 'Name',
          health: healthMock,
          instance: mockInstance,
        },
      });
    });

    it.each`
      componentId             | status
      ${'clientConfigServer'} | ${'UNKNOWN'}
      ${'discoveryComposite'} | ${'UNKNOWN'}
      ${'discoveryClient'}    | ${'DOWN'}
      ${'diskSpace'}          | ${'UP'}
    `(
      'should display health components status',
      async ({ componentId, status }) => {
        const clientConfigServer = await screen.findByRole('group', {
          name: componentId,
        });
        expect(
          await within(clientConfigServer).findByRole('status'),
        ).toHaveTextContent(status);
      },
    );

    it('should format diskSpace details correctly', async () => {
      const diskSpaceInfo = await screen.findByRole('group', {
        name: 'diskSpace2',
      });

      // Assert pretty-printed numbers via pretty-bytes and other primitive values
      const dsi = within(diskSpaceInfo);
      // total: 994662584320 bytes -> 995 GB (rounded)
      expect(
        await dsi.findByRole('definition', { name: 'total' }),
      ).toHaveTextContent('1.02 kB');

      // free: 300063879168 bytes -> 300 GB (rounded)
      expect(
        await dsi.findByRole('definition', { name: 'free' }),
      ).toHaveTextContent('2.05 kB');

      // threshold: 10485760 bytes -> 10 MB
      expect(
        await dsi.findByRole('definition', { name: 'threshold' }),
      ).toHaveTextContent('4.1 kB');

      // exists: boolean unchanged
      expect(
        await dsi.findByRole('definition', { name: 'exists' }),
      ).toHaveTextContent('false');
    });

    it('should format object details correctly', async () => {
      const sslInfo = await screen.findByRole('definition', {
        name: 'validChains', // inner <dd role="definition"> within ssl group
      });
      expect(sslInfo).toMatchSnapshot();
    });
  });

  describe('Health .components', () => {
    beforeEach(() => {
      // Clear localStorage and set all components to expanded for these tests
      localStorage.clear();
      // These tests expect components to be visible by default
      const componentsToExpand = [
        'clientConfigServer',
        'discoveryComposite',
        'discoveryClient',
        'diskSpace',
        'root',
      ];
      componentsToExpand.forEach((name) => {
        localStorage.setItem(
          `de.codecentric.spring-boot-admin.health-details.${name}.test-instance-123.collapsed`,
          'false',
        );
      });

      const healthMock = {
        status: 'UP',
        components: {
          clientConfigServer: {
            status: 'UNKNOWN',
            details: { error: 'no property sources located' },
          },
          discoveryComposite: {
            description: 'Discovery Client not initialized',
            status: 'UNKNOWN',
            components: {
              discoveryClient: {
                description: 'Discovery Client not initialized',
                status: 'DOWN',
              },
            },
          },
          diskSpace: {
            status: 'UP',
            details: {
              total: 994662584320,
              free: 116363821056,
              threshold: 10485760,
              exists: true,
            },
          },
        },
      };

      render(HealthDetails, {
        props: {
          health: healthMock,
          name: 'root',
          instance: mockInstance,
        },
      });
    });

    it('should display health status', async () => {
      expect(
        screen.getByRole('group', { name: 'clientConfigServer' }),
      ).toBeInTheDocument();
    });

    it.each`
      componentId             | status
      ${'clientConfigServer'} | ${'UNKNOWN'}
      ${'discoveryComposite'} | ${'UNKNOWN'}
      ${'discoveryClient'}    | ${'DOWN'}
      ${'diskSpace'}          | ${'UP'}
    `(
      'should display health components status',
      async ({ componentId, status }) => {
        const clientConfigServer = await screen.findByRole('group', {
          name: componentId,
        });
        expect(
          await within(clientConfigServer).findByRole('status'),
        ).toHaveTextContent(status);
      },
    );
  });

  describe('Collapsible details functionality', () => {
    beforeEach(() => {
      // Clear localStorage before each test and expand the components used below
      localStorage.clear();
      ['db', 'parent', 'canary'].forEach((name) => {
        localStorage.setItem(
          `de.codecentric.spring-boot-admin.health-details.${name}.test-instance-123.collapsed`,
          'false',
        );
      });
    });

    it('should show toggle button when details exist', async () => {
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
          validationQuery: 'isValid()',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');
      expect(toggleButton).toBeInTheDocument();
      expect(toggleButton).toHaveAttribute('title');
      // Title should be the i18n key for toggle_details
      const title = toggleButton.getAttribute('title');
      expect(title).toContain('toggle_details');
    });

    it('should have proper ARIA attributes on toggle button', async () => {
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');

      // Should have title with toggle_details i18n key
      expect(toggleButton).toHaveAttribute('title');
      const title = toggleButton.getAttribute('title');
      expect(title).toContain('toggle_details');

      // Should have aria-expanded set to true initially (collapsed)
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

      // Should have aria-controls pointing to the details element
      expect(toggleButton).toHaveAttribute('aria-controls');
      const controlsId = toggleButton.getAttribute('aria-controls');
      expect(controlsId).toContain('health-details');
      expect(controlsId).toContain('db');
    });

    it('should update aria-expanded when toggled', async () => {
      const user = userEvent.setup();
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');

      // Initially expanded
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

      // After clicking - collapsed
      await user.click(toggleButton);
      expect(toggleButton).toHaveAttribute('aria-expanded', 'false');

      // After clicking again - expanded
      await user.click(toggleButton);
      expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    });

    it('should not show toggle button when no details exist', async () => {
      const healthMock = {
        status: 'UP',
      };

      render(HealthDetails, {
        props: {
          name: 'simple',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = screen.queryByRole('button');
      expect(toggleButton).not.toBeInTheDocument();
    });

    it('should start collapsed by default', async () => {
      localStorage.clear();
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
          validationQuery: 'isValid()',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      expect(screen.getByText('HSQL Database Engine')).not.toBeVisible();
    });

    it('should hide details when toggle button is clicked', async () => {
      const user = userEvent.setup();
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
          validationQuery: 'isValid()',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');
      await user.click(toggleButton);

      // Details should now be hidden
      expect(screen.queryByText('HSQL Database Engine')).not.toBeVisible();
      expect(screen.queryByText('isValid()')).not.toBeVisible();
    });

    it('should expand details when toggle button is clicked twice', async () => {
      const user = userEvent.setup();
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');

      // First click - expand
      await user.click(toggleButton);
      expect(screen.queryByText('HSQL Database Engine')).not.toBeVisible();

      // Second click - collapse
      await user.click(toggleButton);
      expect(screen.queryByText('HSQL Database Engine')).toBeInTheDocument();
    });

    it('should persist collapsed state in localStorage', async () => {
      const user = userEvent.setup();
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const toggleButton = await screen.findByRole('button');
      await user.click(toggleButton);

      const storageKey = `de.codecentric.spring-boot-admin.health-details.db.${mockInstance.id}.collapsed`;
      expect(localStorage.getItem(storageKey)).toBe('true');
    });

    it('should restore collapsed state from localStorage', async () => {
      const healthMock = {
        status: 'UP',
        details: {
          database: 'HSQL Database Engine',
        },
      };

      const storageKey = `de.codecentric.spring-boot-admin.health-details.db.${mockInstance.id}.collapsed`;
      localStorage.setItem(storageKey, 'false');

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      // Details should be visible because we set collapsed to false in localStorage
      expect(await screen.findByText('HSQL Database Engine')).toBeVisible();
    });

    it('should handle child health components correctly', async () => {
      const healthMock = {
        status: 'UP',
        components: {
          db: {
            status: 'UP',
            details: {
              database: 'HSQL Database Engine',
            },
          },
        },
      };

      render(HealthDetails, {
        props: {
          name: 'parent',
          health: healthMock,
          instance: mockInstance,
        },
      });

      // Child component should be rendered
      const dbComponent = await screen.findByRole('group', { name: 'db' });
      expect(dbComponent).toBeInTheDocument();
    });

    it('should render details belonging to a nested health contributor', async () => {
      localStorage.setItem(
        `de.codecentric.spring-boot-admin.health-details.parent.${mockInstance.id}.collapsed`,
        'false',
      );
      localStorage.setItem(
        `de.codecentric.spring-boot-admin.health-details.discoveryComposite.${mockInstance.id}.collapsed`,
        'false',
      );
      localStorage.setItem(
        `de.codecentric.spring-boot-admin.health-details.discoveryClient.${mockInstance.id}.collapsed`,
        'false',
      );
      const healthMock = {
        status: 'UP',
        details: {
          discoveryComposite: {
            status: 'UP',
            details: {
              discoveryClient: {
                status: 'UP',
                details: {
                  services: 3,
                  description: 'Connected to discovery',
                },
              },
            },
          },
        },
      };

      render(HealthDetails, {
        props: {
          name: 'parent',
          health: healthMock,
          instance: mockInstance,
        },
      });

      expect(
        await screen.findByRole('definition', { name: 'services' }),
      ).toHaveTextContent('3');
      expect(
        screen.getByRole('definition', { name: 'description' }),
      ).toHaveTextContent('Connected to discovery');
    });

    it('should render both child contributors and ordinary details in a composite', async () => {
      localStorage.setItem(
        `de.codecentric.spring-boot-admin.health-details.parent.${mockInstance.id}.collapsed`,
        'false',
      );
      localStorage.setItem(
        `de.codecentric.spring-boot-admin.health-details.childComponent.${mockInstance.id}.collapsed`,
        'false',
      );
      const healthMock = {
        status: 'UP',
        details: {
          childComponent: {
            status: 'UP',
            details: {
              detail: 'child detail',
            },
          },
          message: 'composite detail',
        },
      };

      render(HealthDetails, {
        props: {
          name: 'parent',
          health: healthMock,
          instance: mockInstance,
        },
      });

      expect(
        await screen.findByRole('group', { name: 'childComponent' }),
      ).toBeInTheDocument();
      expect(screen.getByText('composite detail')).toBeInTheDocument();
      expect(
        screen.getByRole('definition', { name: 'detail' }),
      ).toHaveTextContent('child detail');
    });

    it('should not show toggle button when details only contain child health components', async () => {
      const healthMock = {
        status: 'UP',
        details: {
          childComponent: {
            status: 'UP',
            details: {},
          },
        },
      };

      render(HealthDetails, {
        props: {
          name: 'parent',
          health: healthMock,
          instance: mockInstance,
        },
      });

      // No toggle button because all details are child health components
      const toggleButton = screen.queryByRole('button');
      expect(toggleButton).not.toBeInTheDocument();
    });

    it('should not render HTML/script markup contained in a string detail value', async () => {
      const maliciousValue =
        '<img src="/__nonexistent__.png" onerror="window.__xss = 1">';

      const healthMock = {
        status: 'UP',
        details: {
          canary: maliciousValue,
        },
      };

      render(HealthDetails, {
        props: {
          name: 'db',
          health: healthMock,
          instance: mockInstance,
        },
      });

      const canaryDetail = await screen.findByRole('definition', {
        name: 'canary',
      });

      // sanitize-html strips disallowed tags (e.g. <img>) entirely, so no
      // markup and no onerror handler must reach the DOM.
      expect(canaryDetail.innerHTML).not.toContain('<img');
      expect(canaryDetail.innerHTML).not.toContain('onerror');
      expect(document.querySelectorAll('img').length).toBe(0);
      expect((window as any).__xss).toBeUndefined();
    });
  });
  describe('Plain primitive health values (e.g. OFFLINE timeout details)', () => {
    it('should display plain string values when health is a primitive', async () => {
      render(HealthDetails, {
        props: {
          name: 'exception',
          health: 'java.util.concurrent.TimeoutException',
          instance: mockInstance,
        },
      });

      const group = await screen.findByRole('group', { name: 'exception' });
      expect(group).toHaveTextContent('java.util.concurrent.TimeoutException');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('should sanitize HTML/script markup in plain string health values', async () => {
      render(HealthDetails, {
        props: {
          name: 'message',
          health:
            'Timeout <img src="/__nonexistent__.png" onerror="window.__xss_plain = 1">',
          instance: mockInstance,
        },
      });

      const group = await screen.findByRole('group', { name: 'message' });
      expect(group).toHaveTextContent('Timeout');
      expect(group.innerHTML).not.toContain('<img');
      expect((window as any).__xss_plain).toBeUndefined();
    });
  });
});
