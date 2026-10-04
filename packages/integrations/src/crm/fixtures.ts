import hubspotContactCreated from '../hubspot/fixtures/contact-created.json' with { type: 'json' };
import hubspotContactSearchEmpty from '../hubspot/fixtures/contact-search-empty.json' with { type: 'json' };
import hubspotContactSearch from '../hubspot/fixtures/contact-search.json' with { type: 'json' };
import hubspotContactsPage from '../hubspot/fixtures/contacts-page.json' with { type: 'json' };
import hubspotDealCreated from '../hubspot/fixtures/deal-created.json' with { type: 'json' };
import hubspotUnauthorized from '../hubspot/fixtures/error-unauthorized.json' with { type: 'json' };
import salesforceContactQuery from '../salesforce/fixtures/contact-query.json' with { type: 'json' };
import salesforceInvalidField from '../salesforce/fixtures/error-invalid-field.json' with { type: 'json' };
import salesforceLeadCreated from '../salesforce/fixtures/lead-created.json' with { type: 'json' };
import salesforceQueryEmpty from '../salesforce/fixtures/query-empty.json' with { type: 'json' };
import salesforceToken from '../salesforce/fixtures/token.json' with { type: 'json' };

/** Responses recorded from the HubSpot and Salesforce APIs (personal data replaced). */
export const HUBSPOT_FIXTURES = {
  contactSearch: hubspotContactSearch,
  contactSearchEmpty: hubspotContactSearchEmpty,
  contactCreated: hubspotContactCreated,
  dealCreated: hubspotDealCreated,
  contactsPage: hubspotContactsPage,
  unauthorized: hubspotUnauthorized,
};

export const SALESFORCE_FIXTURES = {
  token: salesforceToken,
  contactQuery: salesforceContactQuery,
  queryEmpty: salesforceQueryEmpty,
  leadCreated: salesforceLeadCreated,
  invalidField: salesforceInvalidField,
};
