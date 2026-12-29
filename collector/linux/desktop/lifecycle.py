"""Pure decisions for optional hide-to-tray; testable without GTK or D-Bus."""
class TrayLifetime:
    def __init__(self, requested=False):
        self.requested=bool(requested)
        self.registered=False
        self.hidden=False
        self.ended=False
    def should_register(self,generation,host_ready):
        # Consumer graph starts paused at generation 0. Only explicit Welcome
        # Start increments the generation; never expose Resume before consent.
        return (self.requested and not self.registered and not self.ended and
                type(generation) is int and generation>0 and host_ready is True)
    def registration_succeeded(self):
        if not self.requested or self.ended: raise RuntimeError("TRAY_NOT_REQUESTED")
        self.registered=True
    def close_window(self,host_ready,graph_alive):
        if self.requested and self.registered and host_ready is True and graph_alive is True and not self.ended:
            self.hidden=True
            return "hide"
        self.ended=True
        return "exit"
    def show_window(self):
        if self.registered and not self.ended:
            self.hidden=False
            return True
        return False
    def shutdown(self):
        self.ended=True
        self.hidden=False
        self.registered=False
