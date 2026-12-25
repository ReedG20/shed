// Electron owns the NSView. Only accept its handle from the main process.
#define NAPI_VERSION 8
#include <node_api.h>
#include <stdlib.h>
#include <string.h>

typedef void (*Completion)(void *, const char *);
extern void captureTestWindow(void *, void *, Completion);
extern bool setGlass(void *, const char *);

static void deliver(napi_env env, napi_value callback, void *context,
                    void *data) {
  if (env && callback) {
    napi_value result, receiver;
    napi_get_undefined(env, &receiver);
    napi_create_string_utf8(env, data, NAPI_AUTO_LENGTH, &result);
    napi_call_function(env, receiver, callback, 1, &result, NULL);
  }
  free(data);
}

static void complete(void *context, const char *text) {
  napi_threadsafe_function fn = context;
  char *copy = strdup(text);
  if (napi_call_threadsafe_function(fn, copy, napi_tsfn_nonblocking) != napi_ok)
    free(copy);
  napi_release_threadsafe_function(fn, napi_tsfn_release);
}

static bool view(napi_env env, napi_value value, void **out) {
  void *bytes;
  size_t size;
  if (napi_get_buffer_info(env, value, &bytes, &size) != napi_ok ||
      size != sizeof(void *)) {
    napi_throw_type_error(env, NULL, "Expected a window handle");
    return false;
  }
  *out = *(void **)bytes;
  return true;
}

static napi_value glass(napi_env env, napi_callback_info info) {
  napi_value args[2], result;
  size_t n = 2, length;
  void *host;
  napi_get_cb_info(env, info, &n, args, NULL, NULL);
  if (n != 2 || !view(env, args[0], &host) ||
      napi_get_value_string_utf8(env, args[1], NULL, 0, &length) != napi_ok)
    return NULL;
  char *json = malloc(length + 1);
  napi_get_value_string_utf8(env, args[1], json, length + 1, NULL);
  napi_get_boolean(env, setGlass(host, json), &result);
  free(json);
  return result;
}

static napi_value capture(napi_env env, napi_callback_info info) {
  napi_value args[2], name;
  size_t n = 2;
  void *host;
  napi_threadsafe_function fn;
  napi_get_cb_info(env, info, &n, args, NULL, NULL);
  if (n != 2 || !view(env, args[0], &host)) return NULL;
  napi_create_string_utf8(env, "Shed capture", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, args[1], NULL, name, 0, 1, NULL,
                                      NULL, NULL, deliver, &fn) == napi_ok)
    captureTestWindow(host, fn, complete);
  return NULL;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "glass", NAPI_AUTO_LENGTH, glass, NULL, &fn);
  napi_set_named_property(env, exports, "glass", fn);
  napi_create_function(env, "capture", NAPI_AUTO_LENGTH, capture, NULL, &fn);
  napi_set_named_property(env, exports, "capture", fn);
  return exports;
}
NAPI_MODULE(shed, init)
