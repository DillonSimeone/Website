"""Listen on one selected port. Never pulse RTS to open the monitor."""
import sys
import time


def listen(serial, port, baud, output, status, clock=time.monotonic, sleep=time.sleep):
    deadline = clock() + 10
    announced = False
    while True:
        try:
            with serial.Serial(None, baud, timeout=0.1) as stream:
                stream.rts = False
                stream.dtr = False
                stream.port = port
                stream.open()
                status("Connected to " + port)
                announced = False
                while True:
                    data = stream.read(1024)
                    if data:
                        output(data)
                        deadline = clock() + 10
        except (serial.SerialException, OSError) as error:
            if clock() >= deadline:
                status("Cannot reconnect to " + port + ". Check the selected port and close other monitors. " + str(error))
                return 1
            if not announced:
                status("Waiting for " + port + " to return...")
                announced = True
            sleep(0.25)


if __name__ == "__main__":
    import serial

    def message(text):
        print("[Monitor] " + text, file=sys.stderr, flush=True)

    sys.exit(listen(serial, sys.argv[1], int(sys.argv[2]), sys.stdout.buffer.write, message))
