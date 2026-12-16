// Deer mode language overlay for Hermes desktop v1.0.4.
// ES module: import { DEER_OVERLAY, DEER_KEYS } from './deer-overlay.js'
// Pass DEER_OVERLAY as `translations` to registerAppLocale('en', { translations }).
// Only keys whose bundled English value mentions subagent are overridden; all
// other copy comes from the bundled catalog. Function-valued keys stay functions.

export const DEER_OVERLAY = {
  promptNotices: {
    desktopCommands: {
      agentsEmpty: 'No active deers or background processes in this chat.',
      subagentsHeader: count => `Deers (${count}):`,
      subagentFallback: 'deer'
    }
  },
  settings: {
    subpages: {
      advancedDelegation: 'Deers'
    },
    model: {
      tasks: {
        review: {
          hint: '/review reviewer deer'
        }
      },
      subagents: {
        providerLabel: 'Deer Provider',
        modelLabel: 'Deer Model',
        customProviderLabel: 'Custom deer provider',
        parentModelWarning:
          'The chosen provider must support the parent model. A provider-only route can fail if the model is incompatible. If that provider sets its own default model, deers use that one instead.',
        routing: {
          settingsTitle: 'Deer defaults',
          intro: 'How each deer gets its model.',
          modes: {
            default: {
              description: 'Every deer runs on the deer model below.'
            },
            model_map: {
              description: 'Name a few models. The agent picks one for each deer.'
            },
            profile_routes: {
              description: 'Deers run as one of your profiles, with its own model, skills and keys.'
            }
          },
          modeFailed: 'Could not change deer routing',
          loadFailed: 'Could not load deer routing',
          blockedDetail: 'This mode is saved, so Hermes refuses every deer instead of quietly using Default.',
          blockedMissing: 'Deers will not start until Advanced Delegation is installed.',
          blockedDisabled: 'Deers will not start until Advanced Delegation is turned on for this profile.',
          blockedNotLoaded: 'Deers will not start until Hermes loads Advanced Delegation. Restart Hermes to finish.',
          blockedUnavailable: label =>
            `Deers will not start until ${label} can run here. Its plugin reports it cannot.`,
          blockedUnregistered: name =>
            `Deers will not start until a plugin that provides “${name}” is installed and turned on.`,
          modelRoutesEmpty: "No routes yet. Until you add one, deers use the main agent's model.",
          deleteConfirmBody: 'Deers can no longer pick it.',
          dialogDesc: 'The agent reads the name and description to decide which route a deer takes.',
          effortInherit: 'Deer default',
          profileRoutesTitle: 'Profiles deers can run as',
          inactiveModelMap: route =>
            `Model routes pick each deer's model. Deers that pick no route use “${route}”.`,
          inactiveProfiles: profile =>
            `Profile routes pick each deer's profile. Deers that pick no profile run as “${profile}”.`,
          inactiveModelMapNoDefault: "Model routes pick each deer's model. Deers that pick no route use the main agent's model.",
          inactiveProfilesNoDefault: "Profile routes pick each deer's profile. Deers that pick no profile use the main agent's model.",
          inactivePlugin: label => `${label} decides each deer's model, so this setting does not apply.`
        }
      }
    }
  },
  agents: {
    subtitle: 'Live deer activity for the current turn.',
    emptyTitle: 'No deers out grazing',
    steerPlaceholder: 'Nudge this deer',
    requestRejected: 'The deer did not accept the request'
  },
  sidebar: {
    row: {
      statusDelegatingAdvanced: count => `${count} ${count === 1 ? 'deer' : 'deers'}`,
      popoverWorkingAdvanced: count => `Writing reply · ${count} ${count === 1 ? 'deer' : 'deers'} out grazing`,
      popoverDelegatingAdvanced: count => `${count} ${count === 1 ? 'deer' : 'deers'} out grazing`,
      srDelegatingAdvanced: count => `reply ready, ${count} ${count === 1 ? 'deer' : 'deers'} still out grazing`,
      srAllTasksDoneAdvanced: 'the herd is home'
    }
  },
  composer: {
    commandDescs: {
      '/review': 'Spawn an independent deer to review the work just discussed (PR, code, docs)'
    }
  },
  statusStack: {
    subagent: 'Deer',
    subagents: count => `${count} Deer${count === 1 ? '' : 's'}`
  },
  updates: {
    wait: {
      kindSubagent: 'Deer'
    }
  },
  shell: {
    statusbar: {
      subagents: count => `${count} deer${count === 1 ? '' : 's'}`,
      contextUsagePanel: {
        categories: {
          subagent_definitions: 'Deer definitions'
        }
      }
    }
  }
}

export const DEER_KEYS = [
  'promptNotices.desktopCommands.agentsEmpty',
  'promptNotices.desktopCommands.subagentsHeader',
  'promptNotices.desktopCommands.subagentFallback',
  'settings.subpages.advancedDelegation',
  'settings.model.tasks.review.hint',
  'settings.model.subagents.providerLabel',
  'settings.model.subagents.modelLabel',
  'settings.model.subagents.customProviderLabel',
  'settings.model.subagents.parentModelWarning',
  'settings.model.subagents.routing.settingsTitle',
  'settings.model.subagents.routing.intro',
  'settings.model.subagents.routing.modes.default.description',
  'settings.model.subagents.routing.modes.model_map.description',
  'settings.model.subagents.routing.modes.profile_routes.description',
  'settings.model.subagents.routing.modeFailed',
  'settings.model.subagents.routing.loadFailed',
  'settings.model.subagents.routing.blockedDetail',
  'settings.model.subagents.routing.blockedMissing',
  'settings.model.subagents.routing.blockedDisabled',
  'settings.model.subagents.routing.blockedNotLoaded',
  'settings.model.subagents.routing.blockedUnavailable',
  'settings.model.subagents.routing.blockedUnregistered',
  'settings.model.subagents.routing.modelRoutesEmpty',
  'settings.model.subagents.routing.deleteConfirmBody',
  'settings.model.subagents.routing.dialogDesc',
  'settings.model.subagents.routing.effortInherit',
  'settings.model.subagents.routing.profileRoutesTitle',
  'settings.model.subagents.routing.inactiveModelMap',
  'settings.model.subagents.routing.inactiveProfiles',
  'settings.model.subagents.routing.inactiveModelMapNoDefault',
  'settings.model.subagents.routing.inactiveProfilesNoDefault',
  'settings.model.subagents.routing.inactivePlugin',
  'agents.subtitle',
  'agents.emptyTitle',
  'agents.steerPlaceholder',
  'agents.requestRejected',
  'sidebar.row.statusDelegatingAdvanced',
  'sidebar.row.popoverWorkingAdvanced',
  'sidebar.row.popoverDelegatingAdvanced',
  'sidebar.row.srDelegatingAdvanced',
  'sidebar.row.srAllTasksDoneAdvanced',
  'composer.commandDescs./review',
  'statusStack.subagent',
  'statusStack.subagents',
  'updates.wait.kindSubagent',
  'shell.statusbar.subagents',
  'shell.statusbar.contextUsagePanel.categories.subagent_definitions'
]
